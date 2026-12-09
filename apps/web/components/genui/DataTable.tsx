import { useId, type ReactNode } from 'react';
import { esDinero, formatearDecimal, formatearDinero, formatearFecha, formatearPorcentaje } from '@/lib/genui/formato';
import { quienPuso } from '@/lib/genui/procedencia';
import type { DataTableV1Data } from '@/generado/tipos';
import { cn } from '@/lib/utils';
import { Acciones } from './Acciones';
import { Procedencia } from './Procedencia';
import { Tarjeta } from './Tarjeta';
import type { PropsBase } from './tipos';

type Columna = DataTableV1Data['columnas'][number];
const DERECHA = new Set(['numero', 'dinero', 'porcentaje']);

/** Una celda segun el tipo de su columna. Dinero llega como {monto, moneda}; los numeros, como numero o string del servidor. */
export function celda(valor: unknown, tipo: Columna['tipo']): ReactNode {
  if (valor === null || valor === undefined || valor === '') return <span aria-label="sin dato">—</span>;
  if (esDinero(valor)) return formatearDinero(valor);
  if (typeof valor === 'object') return JSON.stringify(valor);
  const s = String(valor);
  switch (tipo) {
    case 'numero':
      return formatearDecimal(s);
    case 'porcentaje':
      return formatearPorcentaje(s);
    case 'fecha':
      return formatearFecha(s);
    case 'estado':
      return <span className="chip">{s}</span>;
    default:
      return s;
  }
}

export function DataTable({ data, acciones, intentId, emitir }: PropsBase<DataTableV1Data>) {
  const id = useId();
  const titulo = data.titulo ?? 'Tabla de datos';
  const filas = data.filas as Record<string, unknown>[];
  return (
    <Tarjeta
      titulo={titulo}
      tituloId={`${id}-t`}
      marca={data.titulo && quienPuso('DataTable', 1, 'titulo') === 'modelo' ? <Procedencia quien="modelo" palabra="título elegido por el modelo" /> : null}
      data-componente="DataTable"
    >
      {/* El scroll horizontal es de la tabla, no de la pagina; con teclado se alcanza por el tabindex. */}
      <div className="overflow-x-auto rounded-lg border border-trazo" role="region" aria-labelledby={`${id}-t`} tabIndex={0}>
        <table className="w-full min-w-max border-collapse text-left text-sm">
          <caption className="sr-only">{titulo}</caption>
          <thead>
            <tr className="border-b border-trazo bg-hundido">
              {data.columnas.map((c) => (
                <th key={c.id} scope="col" className={cn('px-3 py-2.5 text-xs font-bold tracking-wide whitespace-nowrap text-tenue uppercase', c.tipo && DERECHA.has(c.tipo) && 'text-right')}>
                  {c.etiqueta}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filas.map((f, i) => (
              <tr key={i} className="border-b border-trazo last:border-b-0 hover:bg-hundido">
                {data.columnas.map((c) => (
                  <td key={c.id} className={cn('px-3 py-2.5', c.tipo && DERECHA.has(c.tipo) ? 'datos text-right' : c.tipo === 'fecha' ? 'datos' : '')}>
                    {celda(f[c.id], c.tipo)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {data.truncada ? (
        <p role="note" className="mt-3 rounded-md border border-trazo bg-hundido px-3 py-2 text-sm" data-truncada>
          <span className="font-semibold">Resultado recortado. </span>
          Se muestran {filas.length} filas{data.total_filas !== undefined ? ` de ${formatearDecimal(data.total_filas)}` : ''}. Acotá el pedido (período, filtro) para ver el resto.
        </p>
      ) : data.total_filas !== undefined ? (
        <p className="datos mt-3 text-xs text-tenue">{formatearDecimal(data.total_filas)} filas</p>
      ) : null}
      <footer className="mt-3">
        <Procedencia quien={quienPuso('DataTable', 1, 'filas')} palabra="datos del servidor" />
      </footer>
      <div className="mt-3">
        <Acciones acciones={acciones} intentId={intentId} emitir={emitir} />
      </div>
    </Tarjeta>
  );
}
