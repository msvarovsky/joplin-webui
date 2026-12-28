// Drag and drop: notes and notebooks onto notebooks, and tags from the sidebar onto notes.
// Browsers only reveal a drag's data on drop, but its types are visible while dragging, which is how a
// drop target knows what's over it (and ignores, say, a file from the desktop).
import { app } from '#lib/app.svelte.ts';

export const noteDragType = 'application/x-joplin-note';
export const tagDragType = 'application/x-joplin-tag';
export const folderDragType = 'application/x-joplin-folder';

/**
 * `note` / `tag`: that kind of item is being dragged. `overFolder` / `overNote`: the notebook or note it's
 * currently above ('' = none). `folder`: the id of the
 * notebook being dragged ('' = none), so targets that can't take it don't light up. `overTop`: it's above the
 * "Notebooks" heading, which moves it to the top level. Shared so every level of the tree and every row of the list can see it.
 */
export const drag = $state({ note: false, tag: false, overFolder: '', overNote: '', folder: '', overTop: false });

/** Whether notebook `dragged` can move into `target`: not itself, not one of its own sub-notebooks, and not where it already is. */
export function canTakeFolder(target: string, dragged: string): boolean {
	if (!dragged || app.folderById[dragged]?.parent_id === target) return false;
	for (let id = target, guard = 0; id && guard < 100; id = app.folderById[id]?.parent_id ?? '', guard++) {
		if (id === dragged) return false;
	}
	return true;
}

export function endDrag() {
	drag.note = drag.tag = drag.overTop = false;
	drag.overFolder = drag.overNote = drag.folder = '';
}
