# Stage 1: Build aplikasi frontend Vite + TypeScript menggunakan Node.js 22
# (sesuai versi Node.js di .github/workflows/ci.yml)
FROM node:22-alpine AS builder

WORKDIR /app

# Salin manifest dependensi lebih dulu agar layer `npm ci` bisa di-cache
# selama package.json dan package-lock.json tidak berubah.
COPY package.json package-lock.json ./
RUN npm ci

# Salin sisa source code (sudah disaring oleh client/.dockerignore).
COPY . .

# Jalankan typecheck (tsc --noEmit) dan build produksi (vite build) ke /app/dist.
RUN npm run build

# Stage 2: Runtime ringan berbasis Nginx untuk menyajikan file statis hasil build.
# Node.js, npm, TypeScript, dan devDependencies tidak ikut ke image akhir.
FROM nginx:stable-alpine AS runtime

# Hapus halaman bawaan Nginx agar hanya aset BeamP2P yang tersedia.
RUN rm -rf /usr/share/nginx/html/*

# Salin hasil build produksi dari stage builder ke document root Nginx.
COPY --from=builder /app/dist /usr/share/nginx/html

# Salin konfigurasi virtual host & reverse proxy BeamP2P.
COPY nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80

# Jalankan Nginx di foreground agar Docker dapat memantau proses utama container.
CMD ["nginx", "-g", "daemon off;"]
