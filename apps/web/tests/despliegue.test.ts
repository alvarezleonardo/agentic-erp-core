// @vitest-environment node
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { POST as crearSesionRuta } from '../app/api/sesion/route';
import { directorioContratos } from '../lib/servidor/contratos';
import { CABECERAS_ESTATICAS, politicaCsp } from '../lib/servidor/csp';
import { ipDe, LimitePorIp, limitePorIp, reiniciarLimite } from '../lib/servidor/limiteIp';
import { reiniciarRegistro } from '../lib/servidor/sesiones';

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  reiniciarLimite();
  await reiniciarRegistro();
});

describe('limite de sesiones por IP', () => {
  it('deja pasar hasta el tope dentro de la ventana y rechaza el resto con el tiempo de espera', () => {
    let t = 1_000;
    const l = new LimitePorIp({ max: 3, ventanaMs: 10_000, reloj: () => t });
    for (let i = 0; i < 3; i++) expect(l.intentar('1.1.1.1')).toEqual({ permitido: true });
    t += 4_000;
    expect(l.intentar('1.1.1.1')).toEqual({ permitido: false, reintentarEnMs: 6_000 });
    // Otra IP no se ve afectada.
    expect(l.intentar('2.2.2.2')).toEqual({ permitido: true });
  });

  it('vuelve a permitir cuando la ventana pasa, y un rechazo no consume cupo', () => {
    let t = 0;
    const l = new LimitePorIp({ max: 1, ventanaMs: 1_000, reloj: () => t });
    expect(l.intentar('a').permitido).toBe(true);
    for (let i = 0; i < 5; i++) expect(l.intentar('a').permitido).toBe(false);
    t = 1_001;
    expect(l.intentar('a').permitido).toBe(true);
  });

  it('la memoria tiene tope: no recuerda mas IP que maxIps', () => {
    const l = new LimitePorIp({ max: 5, maxIps: 10 });
    for (let i = 0; i < 200; i++) l.intentar(`ip-${i}`);
    expect(l.claves).toBeLessThanOrEqual(10);
  });

  it('toma la IP de x-forwarded-for (primer valor), luego x-real-ip y si no, una clave comun', () => {
    expect(ipDe(new Request('http://x', { headers: { 'x-forwarded-for': '9.9.9.9, 10.0.0.1' } }))).toBe('9.9.9.9');
    expect(ipDe(new Request('http://x', { headers: { 'x-real-ip': '8.8.8.8' } }))).toBe('8.8.8.8');
    expect(ipDe(new Request('http://x'))).toBe('desconocida');
  });

  it('POST /api/sesion responde 429 con retry-after al pasarse y no afecta a otra IP', async () => {
    vi.stubEnv('AGENTIC_WEB_MAX_SESIONES_IP', '2');
    reiniciarLimite();
    expect(limitePorIp()).toBeInstanceOf(LimitePorIp);
    const desde = (ip: string) => crearSesionRuta(new Request('http://web.test/api/sesion', { method: 'POST', headers: { 'x-forwarded-for': ip } }));
    expect((await desde('5.5.5.5')).status).toBe(201);
    expect((await desde('5.5.5.5')).status).toBe(201);
    const rechazada = await desde('5.5.5.5');
    expect(rechazada.status).toBe(429);
    expect(Number(rechazada.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(((await rechazada.json()) as { codigo: string }).codigo).toBe('DEMASIADAS_SESIONES');
    expect((await desde('6.6.6.6')).status).toBe(201);
  });
});

describe('cabeceras de seguridad', () => {
  it('la CSP de produccion no permite eval ni inline en scripts, y no deja embeber la pagina', () => {
    const csp = politicaCsp('abc123', false);
    expect(csp).toContain("script-src 'self' 'nonce-abc123' 'strict-dynamic'");
    expect(csp).not.toContain('unsafe-eval');
    expect(csp).not.toMatch(/script-src[^;]*unsafe-inline/);
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("connect-src 'self'");
  });

  it('solo desarrollo suma unsafe-eval, websocket y estilos inline en elementos', () => {
    const csp = politicaCsp('abc123', true);
    expect(csp).toContain("'unsafe-eval'");
    expect(csp).toContain('ws:');
    expect(csp).toContain("style-src-elem 'self' 'unsafe-inline'");
    expect(politicaCsp('abc123', false)).not.toContain("style-src-elem 'self' 'unsafe-inline'");
  });

  it('las cabeceras fijas incluyen nosniff, referrer, X-Frame-Options y Permissions-Policy', () => {
    const nombres = CABECERAS_ESTATICAS.map((c) => c.key);
    expect(nombres).toEqual(expect.arrayContaining(['X-Content-Type-Options', 'Referrer-Policy', 'X-Frame-Options', 'Permissions-Policy']));
  });
});

describe('ubicacion de los contratos', () => {
  it('desde apps/web y desde la raiz del monorepo encuentra contracts/genui', () => {
    expect(directorioContratos()).toMatch(/contracts\/genui$/);
  });

  it('con otro cwd (la raiz del bundle o un subdirectorio) lo encuentra subiendo carpetas', () => {
    const raiz = mkdtempSync(join(tmpdir(), 'despliegue-'));
    mkdirSync(join(raiz, 'contracts/genui'), { recursive: true });
    writeFileSync(join(raiz, 'contracts/genui/envelope.schema.json'), '{}');
    const profundo = join(raiz, 'apps/web/.next/server');
    mkdirSync(profundo, { recursive: true });
    const cwd = vi.spyOn(process, 'cwd');
    for (const donde of [raiz, join(raiz, 'apps/web'), profundo]) {
      cwd.mockReturnValue(donde);
      expect(directorioContratos()).toBe(join(raiz, 'contracts/genui'));
    }
  });

  it('si no esta en ningun lado, el error nombra los lugares probados', () => {
    vi.spyOn(process, 'cwd').mockReturnValue(mkdtempSync(join(tmpdir(), 'vacio-')));
    expect(() => directorioContratos()).toThrow(/CONTRACTS_DIR/);
  });
});
