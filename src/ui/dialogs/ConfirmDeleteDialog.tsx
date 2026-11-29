import type { Project } from '../../model/types';
import type { DeletionEffects } from '../../state/commands';
import { Thumb, type ThumbItem } from '../views/FolderThumbs';
import { Modal } from './DialogShell';

/** One picture of what would be deleted, with its name under it. */
function Card({ entry, name, project }: { entry: ThumbItem; name: string; project: Project }) {
  return (
    <figure className="delete-card">
      <div className="folder-thumb delete-thumb"><Thumb entry={entry} project={project} /></div>
      <figcaption title={name}>{name}</figcaption>
    </figure>
  );
}

/**
 * Asks before a deletion takes more than was asked for: the graphs and results of a deleted table, and the layouts left with no graph,
 * all together in one wrapping row of pictures (no groups), each shown as the small picture it has in the folder overview (the project is the one before the deletion). `what` names what was asked
 * for ("table Data 1", "3 graphs").
 */
export function ConfirmDeleteDialog({ what, effects, project, onConfirm, onClose }: { what: string; effects: DeletionEffects; project: Project; onConfirm: () => void; onClose: () => void }) {
  const charts = effects.charts.flatMap((c) => project.charts.filter((x) => x.id === c.id));
  const analyses = effects.analyses.flatMap((a) => (project.analyses ?? []).filter((x) => x.id === a.id));
  const layouts = effects.layouts.flatMap((l) => (project.layouts ?? []).filter((x) => x.id === l.id));
  return (
    <Modal title="Delete?" confirmLabel="Yes, delete" cancelLabel="No" enterConfirms={false} wide onConfirm={onConfirm} onClose={onClose}>
      <p style={{ margin: '0 0 8px' }}>Deleting {what} also deletes:</p>
      <div className="delete-cards">
        {charts.map((c) => <Card key={c.id} entry={{ kind: 'chart', item: c }} name={c.name} project={project} />)}
        {analyses.map((x) => <Card key={x.id} entry={{ kind: 'analysis', item: x }} name={x.name} project={project} />)}
        {layouts.map((l) => <Card key={l.id} entry={{ kind: 'layout', item: l }} name={l.name} project={project} />)}
      </div>
      <p style={{ margin: '8px 0 0', color: 'var(--muted)' }}>Delete them all? Undo (Ctrl+Z) brings everything back.</p>
    </Modal>
  );
}
