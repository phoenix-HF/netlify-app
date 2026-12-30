FROM python:3.13-slim
# Repère les anciennes images du bot, que mise-a-jour.sh supprime.
LABEL phoenix.bot=oui
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY *.py messages.json ./
CMD ["python", "bot.py"]
