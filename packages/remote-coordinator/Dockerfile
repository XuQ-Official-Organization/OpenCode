FROM node:22-slim AS base

# Install rclone via apt-get (reliable, no zip/unzip dependency)
RUN apt-get update && apt-get install -y --no-install-recommends \
    curl ca-certificates unzip \
    && rm -rf /var/lib/apt/lists/*

# Download and install rclone
RUN curl -fsSL https://downloads.rclone.org/rclone-current-linux-amd64.zip -o /tmp/rclone.zip \
    && unzip -o /tmp/rclone.zip -d /tmp/rclone-extract \
    && cp /tmp/rclone-extract/*/rclone /usr/local/bin/rclone \
    && chmod +x /usr/local/bin/rclone \
    && rm -rf /tmp/rclone.zip /tmp/rclone-extract

WORKDIR /app

COPY package.json ./

RUN npm install

COPY . .

ENV PATH="/usr/local/bin:$PATH"

CMD ["bash", "railway-start.sh"]
