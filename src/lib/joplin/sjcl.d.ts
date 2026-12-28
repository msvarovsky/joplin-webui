// The parts of the Stanford JavaScript Crypto Library used to read data encrypted by older Joplin versions.
declare module 'sjcl' {
	const sjcl: { json: { encrypt(password: string, plain: string, params?: object): string; decrypt(password: string, cipher: string): string } };
	export default sjcl;
}
