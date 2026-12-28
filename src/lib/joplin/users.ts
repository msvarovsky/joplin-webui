// User accounts through the REST API (packages/server/src/routes/api/users.ts).
//
// What the API allows:
//  - anyone: read their own account (id, email, full name, account type, times) and change their
//    own full name, email and password. Limits and permissions can't even be read by non-admins.
//  - admins: list all users with their limits/permissions, create users, and change any user's settings.
import { apiJson } from './client';

export interface Account {
	id: string;
	email: string;
	full_name: string;
	account_type: number;
	created_time: number;
	updated_time: number;
}

/** Limits and permissions as the server stores them. null = "use the server default". */
export interface ManagedUser extends Account {
	is_admin: boolean;
	email_confirmed: boolean;
	must_set_password: boolean;
	enabled: boolean;
	can_upload: number | null;
	can_share_folder: number | null;
	can_receive_folder: number | null;
	max_item_size: number | null;
	max_total_item_size: number | null;
	total_item_size: number;
	is_external: boolean;
}

export const accountTypeNames: Record<number, string> = { 0: 'Default', 1: 'Basic', 2: 'Pro', 3: 'Pro 100 GB', 4: 'Team', 5: 'Self hosted' };

export const getAccount = (id: string) => apiJson<Account>('GET', `api/users/${id}`);

export type AccountPatch = Partial<{ full_name: string; email: string; password: string }>;
export type AdminPatch = AccountPatch & Partial<{
	is_admin: number;
	can_upload: number | null;
	can_share_folder: number | null;
	can_receive_folder: number | null;
	max_item_size: number | null;
	max_total_item_size: number | null;
	must_set_password: number;
}>;

export const updateUser = (id: string, patch: AdminPatch) => apiJson<void>('PATCH', `api/users/${id}`, patch);

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));

/**
 * Admin only. The server's raw list also contains every user's password hash, TOTP secret and SSO code.
 * We copy out only the fields we show, so those never reach app state, storage or the page.
 */
export async function listUsers(): Promise<ManagedUser[]> {
	const { items } = await apiJson<{ items: Record<string, unknown>[] }>('GET', 'api/users');
	return items.map((u) => ({
		id: String(u.id),
		email: String(u.email ?? ''),
		full_name: String(u.full_name ?? ''),
		account_type: Number(u.account_type ?? 0),
		created_time: Number(u.created_time ?? 0),
		updated_time: Number(u.updated_time ?? 0),
		is_admin: !!u.is_admin,
		email_confirmed: !!u.email_confirmed,
		must_set_password: !!u.must_set_password,
		enabled: u.enabled === undefined ? true : !!u.enabled,
		can_upload: num(u.can_upload),
		can_share_folder: num(u.can_share_folder),
		can_receive_folder: num(u.can_receive_folder),
		max_item_size: num(u.max_item_size),
		max_total_item_size: num(u.max_total_item_size),
		total_item_size: Number(u.total_item_size ?? 0),
		is_external: !!u.is_external,
	}));
}

/**
 * Admin only. The server gives a new user a random password they must reset from an email link.
 * If `password` is given we set it right away instead, like the server's own admin form does.
 */
export async function createUser(input: { email: string; full_name: string; password?: string }): Promise<void> {
	await apiJson('POST', 'api/users', { email: input.email, full_name: input.full_name });
	if (!input.password) return;

	const created = (await listUsers()).find((u) => u.email === input.email);
	if (!created) throw new Error('The user was created, but could not be found to set the password.');
	try {
		await updateUser(created.id, { password: input.password, must_set_password: 0 });
	} catch (e) {
		(e as Error).message = `The user was created, but the password was not set: ${(e as Error).message}`;
		throw e;
	}
}
