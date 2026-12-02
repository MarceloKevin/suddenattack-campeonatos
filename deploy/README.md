# Deploy na VPS

Tudo roda em containers (`docker-compose.prod.yml`, projeto `suddenattack`), sem portas no host.
O HTTPS fica no Nginx do driverdokevin (`driverdokevin-nginx-1`), que acessa os containers pela
rede `driverdokevin_edge`:

| Domínio | Container (alias na rede) |
|---|---|
| `sudden.marcelokevin.com.br` `/api/*` | `sudden-api:3000` |
| `sudden.marcelokevin.com.br` (resto) | `sudden-web:80` |
| `files.sudden.marcelokevin.com.br` | `sudden-minio:9000` |

Postgres e Redis ficam só na rede interna do projeto.

## 1. `.env` do backend

```bash
cd ~/suddenattack-campeonatos
cp suddenattack-backend/.env.example suddenattack-backend/.env
nano suddenattack-backend/.env
chmod 600 suddenattack-backend/.env
```

Valores de produção (gere cada senha/segredo com `openssl rand -hex 24`, um diferente para cada):

```
NODE_ENV=production
PORT=3000
FRONTEND_URL=https://sudden.marcelokevin.com.br

POSTGRES_PASSWORD=<senha 1>
REDIS_PASSWORD=<senha 2>
DATABASE_URL=postgresql://suddenattack:<senha 1>@postgres:5432/suddenattack?schema=public
REDIS_URL=redis://:<senha 2>@redis:6379

JWT_ACCESS_SECRET=<segredo 3>
JWT_REFRESH_SECRET=<segredo 4>

S3_ENDPOINT=https://files.sudden.marcelokevin.com.br
S3_BUCKET=suddenattack
S3_ACCESS_KEY=suddenattack
S3_SECRET_KEY=<senha 5>
S3_PUBLIC_URL=https://files.sudden.marcelokevin.com.br/suddenattack
S3_REGION=us-east-1
S3_FORCE_PATH_STYLE=true
```

A senha do Postgres só é aplicada na **primeira** vez que o volume é criado.

## 2. Subir os containers

```bash
./deploy.sh
```

Faz `git pull`, build das imagens e `docker compose up -d`. Use o mesmo comando para atualizar.

## 3. Nginx + certificado

Arquivo de configuração do Nginx: `/home/ubuntu/driverkevin/deploy/nginx/conf.d/default.conf`.
Faça um backup antes: `cp default.conf default.conf.bak`.

1. Cole **só a PARTE 1** de `deploy/nginx-sudden.conf` no final do `default.conf` e recarregue:
   ```bash
   docker exec driverdokevin-nginx-1 nginx -t && docker exec driverdokevin-nginx-1 nginx -s reload
   ```
2. Emita o certificado (um só para os dois domínios):
   ```bash
   docker run --rm \
     -v /home/ubuntu/driverkevin/deploy/certbot/conf:/etc/letsencrypt \
     -v /home/ubuntu/driverkevin/deploy/certbot/www:/var/www/certbot \
     certbot/certbot certonly --webroot -w /var/www/certbot \
     -d sudden.marcelokevin.com.br -d files.sudden.marcelokevin.com.br
   ```
3. Cole a **PARTE 2** e recarregue de novo (mesmo comando do passo 1).

Sempre rode `nginx -t` antes do reload: um erro no `default.conf` derruba **todos** os sites da VPS.

## Comandos úteis

```bash
C="docker compose -f docker-compose.prod.yml --env-file suddenattack-backend/.env"
$C ps                 # estado dos containers
$C logs -f api        # logs da API
$C logs migrate       # resultado das migrations
$C exec api node -e "fetch('http://localhost:3000/api/v1/health').then(r=>r.text()).then(console.log)"
```

Console do MinIO (sem porta pública): `docker run --rm -it --network suddenattack_internal -p 127.0.0.1:9001:9001 alpine/socat tcp-listen:9001,fork,reuseaddr tcp-connect:minio:9001`
e, do seu PC, `ssh -L 9001:localhost:9001 ubuntu@<IP>` → http://localhost:9001.
