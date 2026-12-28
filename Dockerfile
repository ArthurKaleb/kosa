FROM python:3.12-slim
WORKDIR /app
COPY api.py jarvis_grande.py modelo-grande.json ./
ENV PORT=8000
EXPOSE 8000
CMD ["python", "api.py"]
