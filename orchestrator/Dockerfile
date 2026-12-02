FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY telemetrie.proto orchestrateur.py ./
# Le code gRPC est généré ici à partir du .proto, pour rester synchronisé avec lui
RUN python -m grpc_tools.protoc -I. --python_out=. --grpc_python_out=. telemetrie.proto
EXPOSE 8004
CMD ["python", "-u", "orchestrateur.py"]
