'use client';

import { useId, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { claseCampo, Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { mensajeAccion, mensajeFormulario } from '@/lib/genui/mensajes';
import { quienPuso } from '@/lib/genui/procedencia';
import type { FormCardV1Data } from '@/generado/tipos';
import { cn } from '@/lib/utils';
import { Procedencia } from './Procedencia';
import { Tarjeta } from './Tarjeta';
import type { PropsBase } from './tipos';

type Campo = FormCardV1Data['campos'][number];
type Valor = string;

const RE_NUMERO = /^-?\d+(?:[.,]\d+)?$/;
const RE_FECHA = /^\d{4}-\d{2}-\d{2}$/;

const inicial = (c: Campo): Valor => (c.valor === null || c.valor === undefined ? '' : c.tipo === 'si_no' ? (c.valor === true || c.valor === 'si' ? 'si' : c.valor === false || c.valor === 'no' ? 'no' : '') : String(c.valor));

/** Error de un campo, en castellano y diciendo que hacer; `null` si esta bien. */
export function errorDeCampo(c: Campo, v: Valor): string | null {
  const vacio = v.trim() === '';
  if (vacio) return c.requerido ? `Completá ${c.etiqueta.toLowerCase()}.` : null;
  if (c.tipo === 'numero' && !RE_NUMERO.test(v.trim())) return `${c.etiqueta}: escribí un número, por ejemplo 12 o 12,5.`;
  if (c.tipo === 'fecha' && !RE_FECHA.test(v)) return `${c.etiqueta}: elegí una fecha válida.`;
  if (c.tipo === 'seleccion' && !(c.opciones ?? []).some((o) => o.id === v)) return `${c.etiqueta}: elegí una de las opciones.`;
  return null;
}

/** Valor tipado para enviar: numeros con punto decimal, si_no como booleano. */
function valorDeSalida(c: Campo, v: Valor): string | number | boolean | null {
  if (v.trim() === '') return null;
  if (c.tipo === 'si_no') return v === 'si';
  if (c.tipo === 'numero') return Number(v.trim().replace(',', '.'));
  return v.trim();
}

function textoLegible(c: Campo, v: Valor): string {
  if (c.tipo === 'si_no') return v === 'si' ? 'Sí' : 'No';
  if (c.tipo === 'seleccion') return (c.opciones ?? []).find((o) => o.id === v)?.etiqueta ?? v;
  return v.trim();
}

export function FormCard({ data, acciones, intentId, emitir }: PropsBase<FormCardV1Data>) {
  const id = useId();
  const [valores, setValores] = useState<Record<string, Valor>>(() => Object.fromEntries(data.campos.map((c) => [c.id, inicial(c)])));
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [enviando, setEnviando] = useState(false);
  const accionEnviar = acciones.find((a) => a.id === 'enviar');
  const otras = acciones.filter((a) => a.id !== 'enviar');

  async function alEnviar(e: FormEvent): Promise<void> {
    e.preventDefault();
    const nuevos: Record<string, string> = {};
    for (const c of data.campos) {
      const m = errorDeCampo(c, valores[c.id] ?? '');
      if (m) nuevos[c.id] = m;
    }
    setErrores(nuevos);
    if (Object.keys(nuevos).length > 0) return;
    const llenos = data.campos.filter((c) => (valores[c.id] ?? '').trim() !== '');
    setEnviando(true);
    try {
      await emitir(
        mensajeFormulario({
          intentId,
          resumen: llenos.map((c) => `${c.etiqueta}: ${textoLegible(c, valores[c.id] ?? '')}`).join('. '),
          valores: Object.fromEntries(data.campos.map((c) => [c.id, valorDeSalida(c, valores[c.id] ?? '')])),
        }),
      );
    } finally {
      setEnviando(false);
    }
  }

  const fijar = (campo: string, v: Valor): void => setValores((p) => ({ ...p, [campo]: v }));
  const cantidadErrores = Object.keys(errores).length;

  return (
    <Tarjeta
      titulo={data.titulo}
      tituloId={`${id}-t`}
      marca={quienPuso('FormCard', 1, 'titulo') === 'modelo' ? <Procedencia quien="modelo" palabra="formulario armado por el modelo" /> : null}
      data-componente="FormCard"
    >
      {data.descripcion ? <p className="mb-3 text-sm text-tenue">{data.descripcion}</p> : null}
      <form noValidate onSubmit={(e) => void alEnviar(e)} aria-labelledby={`${id}-t`} className="space-y-4">
        {cantidadErrores > 0 ? (
          <p role="alert" className="border-l-2 border-rechazo pl-3 text-sm">
            <span className="font-semibold text-rechazo">Falta corregir {cantidadErrores === 1 ? 'un campo' : `${cantidadErrores} campos`}. </span>
            Revisá los avisos debajo de cada uno.
          </p>
        ) : null}
        <p className="flex items-baseline gap-2 text-sm text-tenue">
          Lo que completes lo escribís vos <Procedencia quien="persona" />
        </p>
        {data.campos.map((c) => {
          const cid = `${id}-${c.id}`;
          const err = errores[c.id];
          const comun = { id: cid, name: c.id, 'aria-invalid': err ? true : undefined, 'aria-describedby': err ? `${cid}-error` : undefined, 'aria-required': c.requerido ? true : undefined } as const;
          const etiqueta = (
            <Label htmlFor={cid}>
              {c.etiqueta}
              {c.requerido ? <span className="text-tenue"> (obligatorio)</span> : null}
            </Label>
          );
          return (
            <div key={c.id} className="space-y-1" data-campo={c.id}>
              {c.tipo === 'si_no' ? (
                <fieldset aria-describedby={comun['aria-describedby']} className="space-y-1">
                  <legend className="text-sm font-semibold">
                    {c.etiqueta}
                    {c.requerido ? <span className="text-tenue"> (obligatorio)</span> : null}
                  </legend>
                  <div className="flex gap-4">
                    {(['si', 'no'] as const).map((op) => (
                      <label key={op} className="flex min-h-10 items-center gap-2">
                        <input type="radio" name={c.id} value={op} checked={valores[c.id] === op} onChange={() => fijar(c.id, op)} className="size-4 accent-papel" />
                        {op === 'si' ? 'Sí' : 'No'}
                      </label>
                    ))}
                  </div>
                </fieldset>
              ) : c.tipo === 'seleccion' ? (
                <>
                  {etiqueta}
                  <select {...comun} value={valores[c.id] ?? ''} onChange={(e) => fijar(c.id, e.target.value)} className={cn(claseCampo, 'min-h-10 border-b-2 border-b-persona')}>
                    <option value="">Elegí una opción</option>
                    {(c.opciones ?? []).map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.etiqueta}
                      </option>
                    ))}
                  </select>
                </>
              ) : (
                <>
                  {etiqueta}
                  <Input
                    {...comun}
                    type={c.tipo === 'fecha' ? 'date' : 'text'}
                    inputMode={c.tipo === 'numero' ? 'decimal' : undefined}
                    autoComplete="off"
                    value={valores[c.id] ?? ''}
                    onChange={(e) => fijar(c.id, e.target.value)}
                    className="border-b-2 border-b-persona"
                  />
                </>
              )}
              {err ? (
                <p id={`${cid}-error`} className="text-sm text-rechazo">
                  {err}
                </p>
              ) : null}
            </div>
          );
        })}
        <div className="flex flex-wrap items-center gap-2">
          {accionEnviar ? (
            <Button type="submit" variant={accionEnviar.kind === 'primary' ? 'primary' : 'secondary'} disabled={enviando} aria-busy={enviando}>
              {accionEnviar.label}
            </Button>
          ) : null}
          {otras.map((a) => (
            <Button key={a.id} variant={a.kind === 'danger' ? 'danger' : a.kind === 'primary' ? 'primary' : a.kind === 'secondary' ? 'secondary' : 'ghost'} disabled={enviando} onClick={() => void emitir(mensajeAccion({ intentId, accionId: a.id }))}>
              {a.label}
            </Button>
          ))}
        </div>
      </form>
    </Tarjeta>
  );
}
