// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import { ESPECIALISTAS } from '@ejemplo/erp-sintetico';
import { GET as especialistaRuta } from '../app/api/sesion/[id]/especialista/[nombre]/route';
import { DELETE as memoriaRuta } from '../app/api/sesion/[id]/especialista/[nombre]/memoria/route';
import { POST as rondaRuta } from '../app/api/sesion/[id]/especialista/[nombre]/ronda/route';
import { POST as mensajeRuta } from '../app/api/sesion/[id]/mensaje/route';
import { POST as crearSesionRuta } from '../app/api/sesion/route';
import { reiniciarLimite } from '../lib/servidor/limiteIp';
import { etiquetaDeSituacion, ETIQUETAS_SITUACION } from '../lib/servidor/especialista';
import { TEXTO_GENERICO, TEXTOS_GUIONADOS, textoDeSituacion } from '../lib/servidor/guionEspecialista';
import { registro, reiniciarRegistro } from '../lib/servidor/sesiones';
import type { ErrorApi, LineaNdjson, RespuestaCrearSesion, RespuestaEspecialista, VistaEspecialista } from '../lib/servidor/tipos';

type Obj = Record<string, unknown>;

afterEach(async () => {
  reiniciarLimite();
  await reiniciarRegistro();
});

const ctxDe = (id: string, nombre: string) => ({ params: Promise.resolve({ id, nombre }) });
async function nueva(): Promise<RespuestaCrearSesion> {
  const res = await crearSesionRuta(new Request('http://web.test/api/sesion', { method: 'POST' }));
  expect(res.status).toBe(201);
  return (await res.json()) as RespuestaCrearSesion;
}
const vistaDe = async (res: Response): Promise<VistaEspecialista> => {
  expect(res.status).toBe(200);
  return ((await res.json()) as RespuestaEspecialista).especialista;
};
const estadoDe = async (id: string, nombre: string): Promise<VistaEspecialista> => vistaDe(await especialistaRuta(new Request('http://web.test/e'), ctxDe(id, nombre)));
const revisar = async (id: string, nombre: string): Promise<VistaEspecialista> => vistaDe(await rondaRuta(new Request('http://web.test/r', { method: 'POST' }), ctxDe(id, nombre)));
const borrar = async (id: string, nombre: string): Promise<VistaEspecialista> => vistaDe(await memoriaRuta(new Request('http://web.test/m', { method: 'DELETE' }), ctxDe(id, nombre)));

let n = 0;
const accion = (v: VistaEspecialista, accionId: 'aceptar' | 'descartar'): Obj => ({ v: '1.1', type: 'ui.action', message_id: `m_esps_${++n}`, intent_id: v.recomendacion!.intentId, action_id: accionId, recomendacion_id: v.recomendacion!.id });
async function enviar(id: string, rol: string, mensaje: Obj): Promise<LineaNdjson[]> {
  const res = await mensajeRuta(new Request('http://web.test/m', { method: 'POST', body: JSON.stringify({ rol, mensaje }) }), { params: Promise.resolve({ id }) });
  expect(res.status).toBe(200);
  return (await res.text())
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as LineaNdjson);
}
const datosDe = (v: VistaEspecialista): Obj => v.recomendacion!.sobre['data'] as Obj;
const NOMBRES = ESPECIALISTAS.map((e) => e.nombre);

describe('lista de especialistas y rondas a pedido', () => {
  it('la lista sale del catalogo y al crear la sesion corre SOLO la ronda de tesoreria', async () => {
    const s = await nueva();
    expect(s.especialistas).toEqual(ESPECIALISTAS.map((e) => ({ nombre: e.nombre, titulo: e.titulo })));
    expect(s.especialistas).toHaveLength(10);
    expect(s.especialista).toMatchObject({ nombre: 'tesoreria', titulo: 'Tesorería', estado: 'recomendacion', rondas: 1 });
    const sw = registro().obtener(s.sesionId)!;
    expect(sw.proveedor.herramientasPedidasRonda).toEqual(['sugerir_recomendaciones_tesoreria', 'consultar_indicador', 'render_ui']);
    for (const nombre of NOMBRES.filter((x) => x !== 'tesoreria')) {
      expect(await estadoDe(s.sesionId, nombre)).toMatchObject({ nombre, estado: 'sin_revisar', rondas: 0 });
    }
    // Mirar el estado no corre nada.
    expect(sw.proveedor.llamadasRonda).toBe(3);
  });

  it('un nombre que no esta en el catalogo responde 404 con un error claro, en las tres rutas, sin repetir lo que se mando', async () => {
    const s = await nueva();
    const malo = 'inventado_<b>';
    const respuestas = [
      await especialistaRuta(new Request('http://web.test/e'), ctxDe(s.sesionId, malo)),
      await rondaRuta(new Request('http://web.test/r', { method: 'POST' }), ctxDe(s.sesionId, malo)),
      await memoriaRuta(new Request('http://web.test/m', { method: 'DELETE' }), ctxDe(s.sesionId, malo)),
    ];
    for (const r of respuestas) {
      expect(r.status).toBe(404);
      const e = (await r.json()) as ErrorApi;
      expect(e.codigo).toBe('ESPECIALISTA_DESCONOCIDO');
      expect(e.mensaje).toContain('tesoreria');
      expect(e.mensaje).toContain('gestion');
      expect(e.mensaje).not.toContain('inventado');
    }
    expect(registro().obtener(s.sesionId)!.proveedor.llamadasRonda).toBe(3);
  });

  it('un nombre valido con una sesion que no existe sigue respondiendo 410', async () => {
    const r = await rondaRuta(new Request('http://web.test/r', { method: 'POST' }), ctxDe('sesion_que_no_existe', 'compras'));
    expect(r.status).toBe(410);
  });
});

describe('guion generico: todas las situaciones del catalogo', () => {
  it('cada especialista corre su ronda en la web y deja una Recommendation valida, con consejo y motivo sin digitos', async () => {
    const s = await nueva();
    const sw = registro().obtener(s.sesionId)!;
    for (const e of ESPECIALISTAS) {
      const v = await revisar(s.sesionId, e.nombre);
      expect(v, `ronda de ${e.nombre}`).toMatchObject({ nombre: e.nombre, titulo: e.titulo, estado: 'recomendacion', modelo: 'guionado' });
      expect(['alta', 'media', 'baja']).toContain(v.prioridad);
      const sobre = v.recomendacion!.sobre;
      expect(sobre['component']).toBe('Recommendation');
      const data = datosDe(v);
      expect(data['especialista']).toBe(e.nombre);
      expect(data['prioridad']).toBe(v.prioridad);
      expect((data['evidencia'] as unknown[]).length).toBeGreaterThan(0);
      expect(JSON.stringify(sobre)).not.toMatch(/"(tool|args)"/);
      expect(`${String(data['consejo'])}${String(data['motivo'])}`, `texto de ${e.nombre}`).not.toMatch(/\d/);
      // Es el texto guionado de SU codigo de situacion, no el de respaldo.
      expect(data['consejo']).toBe(textoDeSituacion(String(data['situacion'])).consejo);
      expect(TEXTOS_GUIONADOS[String(data['situacion'])], `texto propio de ${String(data['situacion'])}`).toBeDefined();
      expect(v.memoria.recuerdos.some((r) => r.situacion === data['situacion'] && r.desenlace === 'pendiente')).toBe(true);
    }
    // Solo lecturas: ninguna ronda declaro ni pidio una escritura.
    expect(sw.proveedor.peticionesRonda.flatMap((p) => p.tools.map((t) => t.name)).some((t) => t.startsWith('preparar_') || t.startsWith('confirmar_'))).toBe(false);
    expect(sw.proveedor.herramientasPedidasRonda.some((t) => t.startsWith('preparar_') || t.startsWith('confirmar_'))).toBe(false);
    expect(sw.turnos.total).toBe(0);
  });

  it('la ronda elige la primera situacion permitida en el orden que devolvio el servidor', async () => {
    const s = await nueva();
    const sw = registro().obtener(s.sesionId)!;
    const lectura = await sw.despliegue.herramientas.invocar('sugerir_recomendaciones_compras', {}, { tenant: 'demo', usuario: 'u', rol: 'lectura' }, { intentId: 'int_t', callId: 'c_t' });
    expect(lectura.resultado.ok).toBe(true);
    const primera = (lectura.resultado.ok ? (lectura.resultado.datos['recomendaciones'] as Obj[]) : [])[0]!;
    const v = await revisar(s.sesionId, 'compras');
    expect(datosDe(v)['recomendacion_id']).toBe(primera['recomendacion_id']);
  });

  it('los textos de las situaciones conocidas no llevan digitos y todas tienen etiqueta legible', () => {
    for (const [codigo, t] of Object.entries(TEXTOS_GUIONADOS)) {
      expect(`${t.consejo}${t.motivo}`, codigo).not.toMatch(/\d/);
      expect(ETIQUETAS_SITUACION[codigo], `etiqueta de ${codigo}`).toBeDefined();
    }
    expect(TEXTO_GENERICO.consejo + TEXTO_GENERICO.motivo).not.toMatch(/\d/);
  });

  it('un codigo sin texto propio (gestion deriva los suyos de las alertas) usa el respaldo, y su etiqueta es legible', () => {
    expect(textoDeSituacion('alerta_nueva_de_gestion_7')).toBe(TEXTO_GENERICO);
    expect(etiquetaDeSituacion('alerta_nueva_de_gestion')).toBe('Alerta nueva de gestion');
    expect(etiquetaDeSituacion('pagos_sin_cobertura')).toBe('Pagos sin cobertura');
  });
});

describe('memoria y registro por especialista', () => {
  it('borrar la memoria de uno no toca la de los otros ni olvida sus recomendaciones: la de tesoreria se sigue pudiendo aceptar', async () => {
    const s = await nueva();
    const compras = await revisar(s.sesionId, 'compras');
    expect(compras.memoria.recuerdos).toHaveLength(1);
    const tesoreria = await estadoDe(s.sesionId, 'tesoreria');
    expect(tesoreria.memoria.recuerdos).toHaveLength(1);

    const vaciada = await borrar(s.sesionId, 'compras');
    expect(vaciada).toMatchObject({ nombre: 'compras', estado: 'memoria_borrada', memoria: { recuerdos: [] } });
    // Tesoreria sigue igual: memoria, recomendacion pendiente y registro.
    const despues = await estadoDe(s.sesionId, 'tesoreria');
    expect(despues.estado).toBe('recomendacion');
    expect(despues.memoria.recuerdos).toHaveLength(1);
    // La de compras ya no se puede aceptar (el registro la olvido); la de tesoreria si.
    const sobrasCompras = (await enviar(s.sesionId, 'operador', accion(compras, 'aceptar'))).flatMap((l) => (l.tipo === 'sobre' ? [l.sobre] : []));
    expect(sobrasCompras.map((x) => String(x['component']))).not.toContain('ConfirmationCard');
    const sobresTesoreria = (await enviar(s.sesionId, 'operador', accion(despues, 'aceptar'))).flatMap((l) => (l.tipo === 'sobre' ? [l.sobre] : []));
    expect(sobresTesoreria.map((x) => String(x['component']))).toContain('ConfirmationCard');
  });

  it('descartar en un especialista no afecta a otro: solo se silencia la situacion de ese', async () => {
    const s = await nueva();
    const compras = await revisar(s.sesionId, 'compras');
    await enviar(s.sesionId, 'lectura', accion(compras, 'descartar'));
    expect(await estadoDe(s.sesionId, 'compras')).toMatchObject({ estado: 'resuelta', desenlace: 'descartada' });
    expect(await estadoDe(s.sesionId, 'tesoreria')).toMatchObject({ estado: 'recomendacion' });
    const otra = await revisar(s.sesionId, 'compras');
    expect(otra.silenciadas.map((x) => x.situacion)).toEqual([datosDe(compras)['situacion']]);
    const tes = await revisar(s.sesionId, 'tesoreria');
    expect(tes.silenciadas).toEqual([]);
  });

  it('la memoria no se comparte entre sesiones', async () => {
    const a = await nueva();
    const b = await nueva();
    const compras = await revisar(a.sesionId, 'compras');
    await enviar(a.sesionId, 'lectura', accion(compras, 'descartar'));
    expect((await revisar(b.sesionId, 'compras')).silenciadas).toEqual([]);
  });
});

describe('cola de rondas por sesion', () => {
  it('pedidos a la vez de varios especialistas corren de a uno, nunca dos rondas juntas', async () => {
    const s = await nueva();
    const sw = registro().obtener(s.sesionId)!;
    const original = sw.proveedor.enRonda.bind(sw.proveedor);
    let activas = 0;
    let maximo = 0;
    const orden: number[] = [];
    sw.proveedor.enRonda = async (guion, fn) => {
      activas++;
      maximo = Math.max(maximo, activas);
      orden.push(activas);
      try {
        return await original(guion, async () => {
          await new Promise((r) => setTimeout(r, 5));
          return fn();
        });
      } finally {
        activas--;
      }
    };
    const pedidos = ['compras', 'stock', 'caja', 'ventas', 'precios', 'gestion'];
    const vistas = await Promise.all(pedidos.map((x) => revisar(s.sesionId, x)));
    expect(maximo).toBe(1);
    expect(orden).toHaveLength(pedidos.length);
    expect(vistas.map((v) => v.nombre)).toEqual(pedidos);
    for (const v of vistas) expect(['recomendacion', 'sin_novedades', 'sin_situaciones']).toContain(v.estado);
  });

  it('mientras espera su turno el especialista figura revisando, y dos pedidos del mismo se juntan en una sola ronda', async () => {
    const s = await nueva();
    const sw = registro().obtener(s.sesionId)!;
    let liberar!: () => void;
    const bloqueo = new Promise<void>((r) => (liberar = r));
    const original = sw.proveedor.enRonda.bind(sw.proveedor);
    let primera = true;
    sw.proveedor.enRonda = async (guion, fn) => {
      if (primera) {
        primera = false;
        await bloqueo;
      }
      return original(guion, fn);
    };
    const p1 = revisar(s.sesionId, 'compras');
    const p2 = revisar(s.sesionId, 'compras');
    const p3 = revisar(s.sesionId, 'stock');
    await new Promise((r) => setTimeout(r, 20));
    expect((await estadoDe(s.sesionId, 'compras')).estado).toBe('revisando');
    expect((await estadoDe(s.sesionId, 'stock')).estado).toBe('revisando');
    liberar();
    const [v1, v2, v3] = await Promise.all([p1, p2, p3]);
    expect(v1.rondas).toBe(1);
    expect(v2.rondas).toBe(1);
    expect(v3.nombre).toBe('stock');
    expect((await estadoDe(s.sesionId, 'compras')).rondas).toBe(1);
  });
});
