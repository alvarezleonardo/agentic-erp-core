import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { ImageResponse } from 'next/og';

export const TAMANO_OG = { width: 1200, height: 630 } as const;
export const ALT_OG = 'agentic-erp-core: a cash withdrawal receipt where the total is marked as calculated by the server';

// Paleta de la aplicacion, tema claro (apps/web/app/globals.css) y de la pagina de presentacion (sitio/).
const C = { fondo: '#e9eef3', superficie: '#ffffff', hundido: '#f3f6f9', trazo: '#d5dde7', tinta: '#101b2c', tenue: '#4a5668', servidor: '#1f4fb8', servidorF: '#e5ecfb', modelo: '#a64b08', modeloF: '#fbebdc', persona: '#1b6a47', personaF: '#e0f2e9' };

/**
 * Lee un archivo de fuente empaquetada (@fontsource, licencia OFL) subiendo desde el cwd: con npm workspaces el paquete
 * queda en el node_modules de la raiz. La imagen se genera en el build, que es donde corre esto.
 */
async function leerFuente(paquete: string, archivo: string): Promise<Buffer> {
  let dir = /* turbopackIgnore: true */ process.cwd();
  for (let nivel = 0; nivel <= 5; nivel++) {
    const ruta = join(dir, 'node_modules', paquete, 'files', archivo);
    if (existsSync(ruta)) return readFile(ruta);
    const padre = dirname(dir);
    if (padre === dir) break;
    dir = padre;
  }
  throw new Error(`No se encontro la fuente ${paquete}/files/${archivo}.`);
}

/** Imagen de vista previa (Open Graph y Twitter), generada por la propia app: sin servicios externos. */
export async function imagenOg(): Promise<ImageResponse> {
  const [negrita, cuerpo] = await Promise.all([leerFuente('@fontsource/atkinson-hyperlegible-next', 'atkinson-hyperlegible-next-latin-700-normal.woff'), leerFuente('@fontsource/atkinson-hyperlegible-next', 'atkinson-hyperlegible-next-latin-600-normal.woff')]);

  // Pastilla de procedencia: color, forma y palabra, igual que en la aplicacion (servidor solido, modelo punteado, persona verde).
  const marca = (texto: string, quien: 'servidor' | 'modelo' | 'persona') => {
    const color = C[quien];
    const relleno = quien === 'servidor' ? C.servidorF : quien === 'modelo' ? C.modeloF : C.personaF;
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 16, whiteSpace: 'nowrap', fontWeight: 600, color, background: relleno, padding: '7px 14px', borderRadius: 999, border: `2px ${quien === 'modelo' ? 'dashed' : 'solid'} ${color}` }}>
        <div style={{ display: 'flex', width: 9, height: 9, background: quien === 'modelo' ? 'transparent' : color, border: quien === 'modelo' ? `2px solid ${color}` : 'none', borderRadius: quien === 'servidor' ? 2 : 9 }} />
        {texto}
      </div>
    );
  };

  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', background: C.fondo, color: C.tinta, fontFamily: 'Atkinson', padding: 56 }}>
        <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', width: 560, paddingRight: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 24, fontWeight: 700 }}>
            <div style={{ display: 'flex', gap: 4 }}>
              <div style={{ display: 'flex', width: 14, height: 14, background: C.servidor, borderRadius: 3 }} />
              <div style={{ display: 'flex', width: 14, height: 14, background: C.modeloF, border: `2px dashed ${C.modelo}`, borderRadius: 14 }} />
              <div style={{ display: 'flex', width: 14, height: 14, background: C.persona, borderRadius: 14 }} />
            </div>
            agentic-erp-core
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', fontFamily: 'AtkinsonBold', fontSize: 58, lineHeight: 1.08, whiteSpace: 'nowrap', fontWeight: 700, letterSpacing: -1.5 }}>
            <div style={{ display: 'flex' }}>The agent proposes,</div>
            <div style={{ display: 'flex' }}>the person decides.</div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', fontSize: 20, color: C.tenue }}>Who set each value is always marked:</div>
            <div style={{ display: 'flex', gap: 10 }}>
              {marca('server', 'servidor')}
              {marca('model proposal', 'modelo')}
              {marca('written by you', 'persona')}
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <div style={{ display: 'flex', flexDirection: 'column', width: 470, background: C.superficie, color: C.tinta, padding: '32px 34px 30px', gap: 18, borderRadius: 20, border: `1px solid ${C.trazo}`, boxShadow: '0 28px 50px -24px rgba(16,27,44,0.45)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'flex', fontFamily: 'AtkinsonBold', fontSize: 30, fontWeight: 700 }}>Cash withdrawal</div>
              <div style={{ display: 'flex', fontSize: 15, color: C.superficie, background: C.tinta, padding: '6px 12px', borderRadius: 999 }}>to confirm</div>
            </div>
            <div style={{ display: 'flex', height: 2, background: C.trazo }} />
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 22 }}>
              <div style={{ display: 'flex' }}>Concept: freight</div>
              {marca('model proposal', 'modelo')}
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 22 }}>
              <div style={{ display: 'flex' }}>Credential</div>
              {marca('written by you', 'persona')}
            </div>
            <div style={{ display: 'flex', height: 2, background: C.trazo }} />
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: C.servidorF, borderLeft: `5px solid ${C.servidor}`, padding: '14px 18px', borderRadius: 6 }}>
              <div style={{ display: 'flex', fontSize: 22 }}>Total</div>
              <div style={{ display: 'flex', fontFamily: 'AtkinsonBold', fontSize: 44, fontWeight: 700 }}>USD 800,00</div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>{marca('calculated by the server', 'servidor')}</div>
          </div>
        </div>
      </div>
    ),
    {
      ...TAMANO_OG,
      fonts: [
        { name: 'AtkinsonBold', data: negrita, weight: 700, style: 'normal' },
        { name: 'Atkinson', data: cuerpo, weight: 600, style: 'normal' },
      ],
    },
  );
}
