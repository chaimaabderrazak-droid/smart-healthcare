# Spyne 2.14 ne fonctionne pas tel quel avec les versions récentes de Python
FROM python:3.10-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app.py .
EXPOSE 8001
CMD ["python", "app.py"]
