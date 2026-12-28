# Builds Joplin WebUI and serves it with `vite preview`, which includes the /api proxy to Joplin Server.
# Build from the project root:  docker build -f deploy/Dockerfile -t joplin-webui .
# Run it:                      docker run -d --name Joplin-WebUI -p 5173:5173 joplin-webui
FROM node:24-alpine

WORKDIR /app
RUN chown node:node /app
USER node

# Dependencies first, so rebuilds that only touch the source reuse this layer.
COPY --chown=node:node package.json package-lock.json ./
RUN npm ci

COPY --chown=node:node . .
# The version shown in the header. `npm run preview` loads the Vite config again, so ENV keeps it for run time too.
ARG APP_VERSION=dev
ENV VITE_APP_VERSION=$APP_VERSION
RUN npm run build

EXPOSE 5173
CMD ["npm", "run", "preview"]
