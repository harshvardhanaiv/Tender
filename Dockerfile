# Stage 1: build the frontend (minified, content-hash versions, pre-compressed). Node is used only here;
# the running image stays Python-only. If a script does not parse, or the TypeScript in frontend/src has a type error,
# the build (and so the deploy) stops here.
FROM node:22-slim AS frontend
WORKDIR /build/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/build.mjs frontend/joined-files.cjs frontend/tsconfig.json ./
COPY frontend/src ./src
COPY web /build/web
RUN npm run build

# Stage 2: the app. Use an official Python runtime as a parent image
FROM python:3.10-slim

# Set environment variables
ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1
ENV PORT=8092

# Default database environment variables
ENV DB_HOST=localhost
ENV DB_PORT=5440
ENV DB_NAME=postgres
ENV DB_USER=postgres
# DB_PASSWORD is deliberately not defaulted: set it in .env / the host environment

# Install system dependencies required for ddddocr and lxml; tesseract reads scanned pages of tender documents
RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential \
    libgl1 \
    libglib2.0-0 \
    tesseract-ocr \
    tesseract-ocr-eng \
    && rm -rf /var/lib/apt/lists/*

# Set the working directory in the container
WORKDIR /app

# Install Python dependencies
COPY requirements.txt /app/
RUN pip install --no-cache-dir --default-timeout=1000 -r requirements.txt

# Copy the current directory contents into the container at /app
COPY . /app/

# The built frontend from stage 1, served instead of web/ (FRONTEND_DIST=0 in .env serves web/ again)
COPY --from=frontend /build/web_dist /app/web_dist
ENV FRONTEND_DIST=1

# Expose the port the app runs on
EXPOSE 8092

# Command to run the application
CMD ["python", "server.py"]
