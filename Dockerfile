FROM node:22.23.4-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci --include=dev
COPY . .
RUN npm run build:aws

FROM node:22.23.4-bookworm-slim
WORKDIR /app
COPY --from=public.ecr.aws/awsguru/aws-lambda-adapter:1.1.0 /lambda-adapter /opt/extensions/lambda-adapter
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=8080 HOSTNAME=0.0.0.0
ENV AWS_LWA_PORT=8080 AWS_LWA_READINESS_CHECK_PATH=/api/health AWS_LWA_ENABLE_COMPRESSION=true
CMD ["node", "server.js"]
