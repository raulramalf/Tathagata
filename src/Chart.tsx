import type { ReactNode } from 'react'

/** Esquema jerárquico: cajas unidas por líneas. Sirve al editor y a la vista de álbumes. */
export function OrgChart<T extends { id: string; children: T[] }>({ nodes, box }: { nodes: T[]; box: (n: T) => ReactNode }) {
  return <ul className="org">{nodes.map((n) => <li key={n.id}>{box(n)}{n.children.length > 0 && <OrgChart nodes={n.children} box={box} />}</li>)}</ul>
}
