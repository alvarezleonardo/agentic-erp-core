import { generarEjemplos } from '@/lib/servidor/ejemplos';
import { Catalogo } from './Catalogo';

export const runtime = 'nodejs';
// Cada pedido corre las frases de nuevo: las propuestas traen su vencimiento y sus tokens son de una sola sesion.
export const dynamic = 'force-dynamic';
export const metadata = { title: 'Componentes · agentic-erp-core' };

export default async function PaginaComponentes() {
  const ejemplos = await generarEjemplos();
  return <Catalogo ejemplos={ejemplos} />;
}
