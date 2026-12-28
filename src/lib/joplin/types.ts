// Values of `type_` in Joplin's serialized items (packages/lib/BaseModel.ts: ModelType).
export enum ModelType {
	Note = 1,
	Folder = 2,
	Resource = 4,
	Tag = 5,
	NoteTag = 6,
	MasterKey = 9,
	Revision = 13,
}

export interface JoplinItem {
	id: string;
	type_: number;
	title?: string;
	body?: string;
	parent_id?: string;
	created_time?: number;
	updated_time?: number;
	user_created_time?: number;
	user_updated_time?: number;
	is_todo?: number;
	todo_completed?: number;
	deleted_time?: number;
	encryption_applied?: number;
	// note_tag
	note_id?: string;
	tag_id?: string;
	// resource
	mime?: string;
	file_extension?: string;
	[key: string]: unknown;
}
