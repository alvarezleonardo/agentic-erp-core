import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { ImageResponse } from 'next/og';

export const TAMANO_OG = { width: 1200, height: 630 } as const;
export const ALT_OG = 'agentic-erp-core: a cash withdrawal receipt where the total is marked as calculated by the server';

// Paleta de la aplicacion (apps/web/app/globals.css).
const C = { carbon: '#14131f', carbon2: '#1e1c30', trazo: '#34315a', papel: '#ece6d6', tinta: '#1b1a2b', tenue: '#9a95b8', servidor: '#7fa8ff', persona: '#f2b84b', modelo: '#b79cf0', servidorP: '#1d4aa8', personaP: '#7a4a00', modeloP: '#5a3ea6', tenueP: '#58546f' };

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
  const [titulo, cuerpo] = await Promise.all([leerFuente('@fontsource/bricolage-grotesque', 'bricolage-grotesque-latin-700-normal.woff'), leerFuente('@fontsource/atkinson-hyperlegible-next', 'atkinson-hyperlegible-next-latin-600-normal.woff')]);

  const marca = (texto: string, color: string, estilo: 'servidor' | 'modelo' | 'persona') => (
    <div style={{ display: 'flex', fontSize: 15, letterSpacing: 2, whiteSpace: 'nowrap', textTransform: 'uppercase', fontWeight: 600, color, padding: '5px 8px', ...(estilo === 'servidor' ? { border: `2px solid ${color}` } : estilo === 'modelo' ? { border: `2px dashed ${color}` } : { borderBottom: `3px solid ${color}` }) }}>{texto}</div>
  );

  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', background: C.carbon, color: C.papel, fontFamily: 'Atkinson', padding: 56 }}>
        <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', width: 560, paddingRight: 16 }}>
          <div style={{ display: 'flex', fontSize: 22, color: C.tenue, letterSpacing: 1 }}>agentic-erp-core</div>
          <div style={{ display: 'flex', flexDirection: 'column', fontFamily: 'Bricolage', fontSize: 54, lineHeight: 1.1, whiteSpace: 'nowrap', fontWeight: 700 }}>
            <div style={{ display: 'flex' }}>The agent proposes,</div>
            <div style={{ display: 'flex' }}>the person decides.</div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', fontSize: 20, color: C.tenue }}>Who set each value is always marked:</div>
            <div style={{ display: 'flex', gap: 14 }}>
              {marca('server', C.servidor, 'servidor')}
              {marca('model proposal', C.modelo, 'modelo')}
              {marca('written by you', C.persona, 'persona')}
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', flex: 1, alignItems: 'center', justifyContent: 'center', background: C.carbon2, border: `2px solid ${C.trazo}`, padding: 28 }}>
          <div style={{ display: 'flex', flexDirection: 'column', width: 460, background: C.papel, color: C.tinta, padding: '34px 34px 30px', gap: 18 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
              <div style={{ display: 'flex', fontFamily: 'Bricolage', fontSize: 30, fontWeight: 700 }}>Cash withdrawal</div>
              <div style={{ display: 'flex', fontSize: 16, color: C.tenueP }}>to confirm</div>
            </div>
            <div style={{ display: 'flex', height: 2, background: C.tinta }} />
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 22 }}>
              <div style={{ display: 'flex' }}>Concept: freight</div>
              {marca('model proposal', C.modeloP, 'modelo')}
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 22 }}>
              <div style={{ display: 'flex' }}>Credential</div>
              {marca('written by you', C.personaP, 'persona')}
            </div>
            <div style={{ display: 'flex', height: 2, background: C.tinta }} />
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'flex', fontSize: 22 }}>Total</div>
              <div style={{ display: 'flex', fontFamily: 'Bricolage', fontSize: 44, fontWeight: 700 }}>USD 800,00</div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>{marca('calculated by the server', C.servidorP, 'servidor')}</div>
          </div>
        </div>
      </div>
    ),
    {
      ...TAMANO_OG,
      fonts: [
        { name: 'Bricolage', data: titulo, weight: 700, style: 'normal' },
        { name: 'Atkinson', data: cuerpo, weight: 600, style: 'normal' },
      ],
    },
  );
}
