// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PROCEDENCIA } from '../generado/procedencia';
import { construir, DIR_CONTRATOS, DIR_GENERADO } from '../scripts/generar';
import { analizarSobre, COMPONENTES_SOPORTADOS, validarDatos, validarMensajeCliente, validarSobre } from '../lib/genui/validar';
import { quienPuso } from '../lib/genui/procedencia';

describe('generado/ al dia con contracts/genui', () => {
  it('lo commiteado es identico a lo que generaria el script ahora (si falla: npm run generar -w @agentic-erp/web)', async () => {
    const esperado = await construir();
    for (const [nombre, contenido] of Object.entries(esperado)) {
      const actual = readFileSync(join(DIR_GENERADO, nombre), 'utf8');
      expect(actual === contenido, `generado/${nombre} esta desactualizado respecto de ${DIR_CONTRATOS}`).toBe(true);
    }
  });

  it('no usa eval ni new Function (apto para una CSP sin unsafe-eval)', () => {
    const js = readFileSync(join(DIR_GENERADO, 'validadores.js'), 'utf8');
    expect(js).not.toMatch(/new Function|\beval\(/);
  });
});

describe('validadores precompilados', () => {
  const money = { monto: '800.00', moneda: 'USD' };

  it('resuelven los $ref relativos entre schemas (money del envelope) y respetan el patron', () => {
    expect(validarDatos('StatusToast', 1, { nivel: 'exito', mensaje: 'Listo', monto: money }).ok).toBe(true);
    expect(validarDatos('StatusToast', 1, { nivel: 'exito', mensaje: 'Listo', monto: { monto: '800', moneda: 'USD' } }).ok).toBe(false);
    expect(validarDatos('StatusToast', 1, { nivel: 'exito', mensaje: 'Listo', monto: { monto: '800.00', moneda: 'usd' } }).ok).toBe(false);
  });

  it('x-source, x-hidden y x-editable no rompen la validacion; el formato date-time se aplica', () => {
    const tarjeta = { proposal_id: 'p1', titulo: 'T', expira_en: '2026-03-31T12:10:00.000Z', confirmation_token: 'tok' };
    expect(validarDatos('ConfirmationCard', 1, tarjeta).ok).toBe(true);
    expect(validarDatos('ConfirmationCard', 1, { ...tarjeta, expira_en: 'mañana' }).ok).toBe(false);
    expect(validarDatos('ConfirmationCard', 1, { ...tarjeta, campo_inventado: 1 }).ok).toBe(false);
    expect(validarDatos('ConfirmationCard', 1, { proposal_id: 'p1' }).ok).toBe(false);
  });

  it('el sobre exige component/version/data en ui.render y valida los mensajes de la pantalla', () => {
    const base = { v: '1.0', type: 'ui.render', message_id: 'm_12345678', session_id: 's', intent_id: 'i' };
    expect(validarSobre(base).ok).toBe(false);
    expect(validarSobre({ ...base, component: 'ErrorNotice', component_version: 1, data: {} }).ok).toBe(true);
    expect(validarMensajeCliente({ v: '1.1', type: 'ui.action', message_id: 'm1', intent_id: 'i', action_id: 'cerrar' }).ok).toBe(true);
    expect(validarMensajeCliente({ v: '1.1', type: 'ui.action', message_id: 'm1', intent_id: 'i', action_id: 'Cerrar!' }).ok).toBe(false);
    expect(validarMensajeCliente({ v: '1.1', type: 'ui.action', message_id: 'm1', intent_id: 'i', action_id: 'confirmar', confirmation: { confirmation_token: 't', step_up: { usuario: 'u' } } }).ok).toBe(false);
  });

  it('un sobre desconocido o con version desconocida no se analiza como componente', () => {
    const base = { v: '1.0', type: 'ui.render', message_id: 'm_12345678', session_id: 's', intent_id: 'i', data: {} };
    expect(analizarSobre({ ...base, component: 'Inventado', component_version: 1 })).toMatchObject({ ok: false, motivo: 'componente_desconocido' });
    expect(analizarSobre({ ...base, component: 'KpiTiles', component_version: 2 })).toMatchObject({ ok: false, motivo: 'version_desconocida' });
    expect(COMPONENTES_SOPORTADOS['ConfirmationCard']).toEqual([1]);
    expect(Object.keys(COMPONENTES_SOPORTADOS)).toHaveLength(10);
  });
});

describe('procedencia derivada del schema', () => {
  const leer = (ruta: string): Record<string, unknown> => JSON.parse(readFileSync(join(DIR_CONTRATOS, ruta), 'utf8')) as Record<string, unknown>;

  it('todo campo de primer nivel con x-source es del servidor; sin x-source, del modelo', () => {
    for (const clave of Object.keys(PROCEDENCIA)) {
      const [nombre, version] = clave.split('@') as [string, string];
      const props = leer(`components/${nombre}.v${version}.schema.json`)['properties'] as Record<string, Record<string, unknown>>;
      for (const [campo, def] of Object.entries(props)) {
        expect(quienPuso(nombre, Number(version), campo), `${nombre}.${campo}`).toBe('x-source' in def ? 'servidor' : 'modelo');
      }
    }
  });

  it('el total es del servidor, los titulos con x-source tambien, y un campo del modelo es del modelo', () => {
    expect(quienPuso('ConfirmationCard', 1, 'total')).toBe('servidor');
    expect(quienPuso('ConfirmationCard', 1, 'lineas[].importe')).toBe('servidor');
    expect(quienPuso('DetailCard', 1, 'titulo')).toBe('servidor');
    expect(quienPuso('DataTable', 1, 'titulo')).toBe('modelo');
    expect(quienPuso('ErrorNotice', 1, 'mensaje')).toBe('modelo');
  });

  it('x-hidden: solo confirmation_token, leido del schema', () => {
    const ocultos = Object.entries(PROCEDENCIA).flatMap(([k, v]) => v.ocultos.map((o) => `${k}:${o}`));
    expect(ocultos).toEqual(['ConfirmationCard@1:confirmation_token']);
  });
});
