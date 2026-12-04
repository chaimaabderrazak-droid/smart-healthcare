"""Service d'authentification : connexion, jetons JWT (HS256) et vérification pour la gateway.

La gateway Nginx appelle /verify/<niveau> avant chaque requête vers un service protégé
(auth_request) ; le jeton est lu dans un cookie HttpOnly, invisible du JavaScript.
"""
import base64
import hashlib
import hmac
import json
import os
import secrets
import time
from typing import Optional

from fastapi import FastAPI, HTTPException, Request, Response
from pydantic import BaseModel, Field

# pas de documentation publique : ce service est derrière la gateway
app = FastAPI(title="Service d'authentification", docs_url=None, redoc_url=None, openapi_url=None)

# Sans JWT_SECRET, une clé aléatoire est créée à chaque démarrage (les sessions sont alors perdues)
SECRET = (os.getenv("JWT_SECRET") or secrets.token_hex(32)).encode()
DUREE_S = int(os.getenv("TOKEN_TTL_S", "3600"))
COOKIE = "token"
COOKIE_SECURE = os.getenv("COOKIE_SECURE", "false").lower() == "true"  # true derrière HTTPS
ITERATIONS = 200_000

# ---------- Comptes de démonstration (à remplacer par une base de données) ----------
UTILISATEURS = {}


def hacher(mot_de_passe, sel):
    return hashlib.pbkdf2_hmac("sha256", mot_de_passe.encode(), sel, ITERATIONS)


def ajouter(identifiant, mot_de_passe, role, nom, patient_id=None, medecin_id=None):
    sel = secrets.token_bytes(16)
    UTILISATEURS[identifiant] = {"role": role, "nom": nom, "patientId": patient_id, "medecinId": medecin_id,
                                 "sel": sel, "hash": hacher(mot_de_passe, sel)}


ajouter("patient1", "patient123", "patient", "Sami Mansour", "P001")
ajouter("patient2", "patient123", "patient", "Leila Gharbi", "P002")
ajouter("patient3", "patient123", "patient", "Karim Jlassi", "P003")
ajouter("medecin", "medecin123", "medecin", "Dr Ben Salah", medecin_id="M001")
ajouter("medecin2", "medecin123", "medecin", "Dr Trabelsi", medecin_id="M002")
ajouter("medecin3", "medecin123", "medecin", "Dr Gharbi", medecin_id="M003")
ajouter("admin", "admin123", "admin", "Administrateur")
FAUX_SEL = secrets.token_bytes(16)  # même durée de calcul pour un identifiant inconnu

# ---------- Jetons JWT (HS256) ----------
def b64(octets):
    return base64.urlsafe_b64encode(octets).rstrip(b"=").decode()


def unb64(texte):
    return base64.urlsafe_b64decode(texte + "=" * (-len(texte) % 4))


def signature(partie):
    return b64(hmac.new(SECRET, partie.encode(), hashlib.sha256).digest())


def creer_jeton(identifiant, utilisateur):
    maintenant = int(time.time())
    entete = b64(json.dumps({"alg": "HS256", "typ": "JWT"}, separators=(",", ":")).encode())
    charge = b64(json.dumps({"sub": identifiant, "role": utilisateur["role"],
                             "pid": utilisateur["patientId"], "mid": utilisateur["medecinId"], "iat": maintenant,
                             "exp": maintenant + DUREE_S}, separators=(",", ":")).encode())
    return f"{entete}.{charge}.{signature(entete + '.' + charge)}"


def lire_jeton(jeton):
    """Retourne la charge du jeton s'il est valide et non expiré, sinon None."""
    try:
        entete, charge, sig = jeton.split(".")
        if not hmac.compare_digest(sig, signature(f"{entete}.{charge}")):
            return None
        if json.loads(unb64(entete)).get("alg") != "HS256":
            return None
        donnees = json.loads(unb64(charge))
        if donnees["exp"] < time.time() or donnees["sub"] not in UTILISATEURS:
            return None
        return donnees
    except Exception:
        return None


def jeton_de(request):
    if request.cookies.get(COOKIE):
        return request.cookies[COOKIE]
    autorisation = request.headers.get("authorization", "")
    return autorisation[7:] if autorisation.lower().startswith("bearer ") else ""


def session(request):
    donnees = lire_jeton(jeton_de(request))
    if donnees is None:
        raise HTTPException(401, "Authentification requise")
    return donnees


# ---------- Limitation des tentatives ----------
ECHECS = {}  # identifiant -> (nombre d'échecs, début de la fenêtre)
MAX_ECHECS, FENETRE_S = 5, 60


def verifier_limite(identifiant):
    nombre, debut = ECHECS.get(identifiant, (0, 0))
    if time.time() - debut > FENETRE_S:
        ECHECS.pop(identifiant, None)
    elif nombre >= MAX_ECHECS:
        raise HTTPException(429, "Trop de tentatives, réessayez dans une minute")


def noter_echec(identifiant):
    if len(ECHECS) > 10_000:
        ECHECS.clear()
    nombre, debut = ECHECS.get(identifiant, (0, time.time()))
    ECHECS[identifiant] = (nombre + 1, debut)


# ---------- Routes ----------
class Connexion(BaseModel):
    username: str = Field(max_length=64)
    password: str = Field(max_length=128)


def profil(identifiant, utilisateur):
    return {"username": identifiant, "nom": utilisateur["nom"], "role": utilisateur["role"],
            "patientId": utilisateur["patientId"], "medecinId": utilisateur["medecinId"]}


@app.post("/login")
def login(data: Connexion, response: Response):
    verifier_limite(data.username)
    utilisateur = UTILISATEURS.get(data.username)
    calcule = hacher(data.password, utilisateur["sel"] if utilisateur else FAUX_SEL)
    if not utilisateur or not hmac.compare_digest(calcule, utilisateur["hash"]):
        noter_echec(data.username)
        raise HTTPException(401, "Identifiant ou mot de passe incorrect")
    ECHECS.pop(data.username, None)
    response.set_cookie(COOKIE, creer_jeton(data.username, utilisateur), max_age=DUREE_S,
                        httponly=True, samesite="strict", secure=COOKIE_SECURE, path="/")
    return profil(data.username, utilisateur)


@app.post("/logout")
def logout(response: Response):
    response.delete_cookie(COOKIE, path="/")
    return {"ok": True}


@app.get("/me")
def me(request: Request):
    donnees = session(request)
    return profil(donnees["sub"], UTILISATEURS[donnees["sub"]])


# Niveaux d'accès, choisis par la gateway pour chaque route (jamais par le client)
NIVEAUX = {"tous": {"patient", "medecin", "admin"}, "personnel": {"medecin", "admin"}}


@app.get("/verify/{niveau}")
def verify(niveau: str, request: Request):
    donnees = session(request)
    if donnees["role"] not in NIVEAUX.get(niveau, set()):
        raise HTTPException(403, "Accès refusé pour ce rôle")
    return Response(status_code=200, headers={"X-User": donnees["sub"], "X-Role": donnees["role"],
                                              "X-Patient-Id": donnees["pid"] or "",
                                              "X-Medecin-Id": donnees.get("mid") or ""})
