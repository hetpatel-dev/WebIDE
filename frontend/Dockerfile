FROM node:20-alpine

WORKDIR /app/frontend

# Copy package files
COPY frontend/package*.json ./

# Install dependencies
RUN npm ci

# Copy the rest of the frontend
COPY frontend/ ./

# Expose port for Vite dev server
EXPOSE 5173

# Start Vite dev server accessible from host
CMD ["npm", "run", "dev"]
