FROM node:20-alpine

# Install Docker CLI
RUN apk add --no-cache docker-cli

WORKDIR /app/backend

# Copy backend package files
COPY backend/package*.json ./

# Install dependencies
RUN npm ci

# Copy the rest of the backend
COPY backend/src ./src

# Expose port
EXPOSE 5000

# Start the application
CMD ["npm", "run", "dev"]
