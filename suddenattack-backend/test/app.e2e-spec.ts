import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { createTestApp } from './utils/create-test-app';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describe('App (e2e)', () => {
  let app: NestFastifyApplication;
  let frontendUrl: string;

  beforeAll(async () => {
    app = await createTestApp();
    frontendUrl = new URL(process.env.FRONTEND_URL ?? '').origin;
  });

  afterAll(async () => {
    await app?.close();
  });

  describe('GET /api/v1/health', () => {
    it('responde 200 com banco e Redis de pé', async () => {
      const res = await app.inject({ method: 'GET', url: '/api/v1/health' });

      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({
        status: 'ok',
        checks: { database: 'up', redis: 'up', storage: 'up' },
      });
    });

    it('gera x-request-id quando o cliente não envia', async () => {
      const res = await app.inject({ method: 'GET', url: '/api/v1/health' });

      expect(res.headers['x-request-id']).toMatch(UUID);
    });

    it('devolve o x-request-id recebido', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/api/v1/health',
        headers: { 'x-request-id': 'e2e-req-1' },
      });

      expect(res.headers['x-request-id']).toBe('e2e-req-1');
    });

    it('aplica os headers de segurança do helmet', async () => {
      const res = await app.inject({ method: 'GET', url: '/api/v1/health' });

      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['content-security-policy']).toBeDefined();
    });
  });

  describe('erros', () => {
    it('rota inexistente responde 404 no formato padrão', async () => {
      const res = await app.inject({ method: 'GET', url: '/api/v1/nao-existe' });

      expect(res.statusCode).toBe(404);
      expect(res.json()).toEqual({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'Recurso não encontrado.',
      });
    });

    it('rotas fora do prefixo /api/v1 não existem', async () => {
      const res = await app.inject({ method: 'GET', url: '/health' });

      expect(res.statusCode).toBe(404);
    });
  });

  describe('CORS', () => {
    it('libera o FRONTEND_URL com credentials', async () => {
      const res = await app.inject({
        method: 'OPTIONS',
        url: '/api/v1/health',
        headers: { origin: frontendUrl, 'access-control-request-method': 'GET' },
      });

      expect(res.headers['access-control-allow-origin']).toBe(frontendUrl);
      expect(res.headers['access-control-allow-credentials']).toBe('true');
    });

    it('não libera outras origens', async () => {
      const otherOrigin = 'https://site-malicioso.example';
      const res = await app.inject({
        method: 'OPTIONS',
        url: '/api/v1/health',
        headers: { origin: otherOrigin, 'access-control-request-method': 'GET' },
      });

      // A origem permitida é fixa; o navegador bloqueia porque ela não bate com a do site.
      expect(res.headers['access-control-allow-origin']).toBe(frontendUrl);
      expect(res.headers['access-control-allow-origin']).not.toBe(otherOrigin);
    });
  });

  describe('Swagger', () => {
    it('publica o documento OpenAPI com o health check', async () => {
      const res = await app.inject({ method: 'GET', url: '/api/docs-json' });

      expect(res.statusCode).toBe(200);
      const doc = res.json<{ paths: Record<string, unknown> }>();
      expect(doc.paths).toHaveProperty(['/api/v1/health']);
    });

    it('serve a interface em /api/docs', async () => {
      const res = await app.inject({ method: 'GET', url: '/api/docs' });

      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toContain('text/html');
    });
  });
});
