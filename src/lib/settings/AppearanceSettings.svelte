<script lang="ts">
	import { prefs } from '#lib/preferences.svelte.ts';
	import { defaultFuzzyOptions, fuzzyLimits, type FieldMode } from '#lib/joplin/fuzzy.ts';

	type Field = 'title' | 'body' | 'tags';
	const fields: { key: Field; label: string }[] = [{ key: 'title', label: 'Title' }, { key: 'body', label: 'Body' }, { key: 'tags', label: 'Tags' }];
	const modes: { value: FieldMode; label: string }[] = [{ value: 'off', label: 'Off' }, { value: 'exact', label: 'Exact' }, { value: 'fuzzy', label: 'Fuzzy' }];
	/** A field can't be switched off when all the others already are: nothing would be searched. */
	const othersOff = (key: Field) => fields.every((f) => f.key === key || prefs.fuzzyOptions[f.key] === 'off');
	import { theme, type Theme } from '#lib/theme.svelte.ts';
	import Icon from '#lib/Icon.svelte';

	const choices: { value: Theme; label: string; hint: string; icon: 'monitor' | 'sun' | 'moon' }[] = [
		{ value: 'system', label: 'System', hint: 'Follow your device', icon: 'monitor' },
		{ value: 'light', label: 'Light', hint: 'Always light', icon: 'sun' },
		{ value: 'dark', label: 'Dark', hint: 'Always dark', icon: 'moon' },
	];
</script>

{#snippet examples(finds: string[], misses: string[])}
	<span class="ex">
		{#each finds as f (f)}<span class="yes"><b>Finds</b> {f}</span>{/each}
		{#each misses as m (m)}<span class="no"><b>Doesn't find</b> {m}</span>{/each}
	</span>
{/snippet}

<section class="card" aria-labelledby="theme-h">
	<h2 id="theme-h">Theme</h2>
	<p class="lead">Saved in this browser only.</p>
	<div class="choices" role="radiogroup" aria-labelledby="theme-h">
		{#each choices as c (c.value)}
			<button class="choice" role="radio" aria-checked={theme.value === c.value} class:on={theme.value === c.value} onclick={() => theme.set(c.value)}>
				<Icon name={c.icon} size={20} />
				<strong>{c.label}</strong>
				<small>{c.hint}</small>
			</button>
		{/each}
	</div>
</section>

<section class="card" aria-labelledby="notes-h">
	<h2 id="notes-h">Notes</h2>
	<p class="lead">Saved in this browser only.</p>
	<label class="toggle">
		<input type="checkbox" checked={prefs.listSubnotebooks} onchange={(e) => prefs.setListSubnotebooks(e.currentTarget.checked)} />
		<span>
			<strong>Show sub-notebooks in the note list</strong>
			<small>When you open a notebook, list the notebooks inside it above its notes.</small>
		</span>
	</label>
	<label class="toggle">
		<input type="checkbox" checked={prefs.colorNotebooks} onchange={(e) => prefs.setColorNotebooks(e.currentTarget.checked)} />
		<span>
			<strong>Colour notebook icons</strong>
			<small>Give each notebook's icon in the sidebar its own colour, taken from its name, as tags have.</small>
		</span>
	</label>
	<label class="toggle">
		<input type="checkbox" checked={prefs.youtubeThumbnails} onchange={(e) => prefs.setYoutubeThumbnails(e.currentTarget.checked)} />
		<span>
			<strong>Add YouTube thumbnails</strong>
			<small>When you save a note with a new YouTube link, download the video's thumbnail and put it above the link. Clicking the thumbnail opens the video.</small>
		</span>
	</label>
	<label class="toggle">
		<input type="checkbox" checked={prefs.fuzzySearch} onchange={(e) => prefs.setFuzzySearch(e.currentTarget.checked)} />
		<span>
			<strong>Fuzzy search</strong>
			<small>Forgiving note search. Notes that contain your words exactly are listed first. Below them, under a "Partial matches" heading, come notes that nearly match: a word with a typo, or the initials of a title. With this off, a note must contain every word you typed, exactly (capitals ignored).</small>
		</span>
	</label>
	{#if prefs.fuzzySearch}
		{@const o = prefs.fuzzyOptions}
		{@const anyFuzzy = o.title === 'fuzzy' || o.body === 'fuzzy' || o.tags === 'fuzzy'}
		{@const editsWhy = o.maxEdits === 0 ? 'Choose 1 or 2 edits above to use this.' : ''}
		{@const typoLenWhy = editsWhy || (anyFuzzy ? '' : 'Set Title, Body or Tags to Fuzzy to use this.')}
		{@const bodyWhy = o.body !== 'fuzzy' ? 'Set Body to Fuzzy to use this.' : editsWhy}
		{@const initialsWhy = o.title !== 'fuzzy' ? 'Set Title to Fuzzy to use this.' : ''}
		{@const initialsLenWhy = initialsWhy || (o.subsequence ? '' : 'Tick "Find a title from its initials" above to use this.')}
		<fieldset class="sub" aria-labelledby="fuzzy-h">
			<legend id="fuzzy-h">Fuzzy search options</legend>
			<p class="fine">Every word you type must be found, either exactly or as a near miss. Notes where all words match exactly come first; the rest are partial matches. Title and body start as Fuzzy and tags as Off; change any field to Exact, Fuzzy or Off. Changes apply to your next search.</p>

			<h4 class="grp">Where to search</h4>
			<div class="opt fields">
				<div class="what">
					<strong>Title, body and tags</strong>
					<small><b>Off</b>: not searched. <b>Exact</b>: only your words as typed (capitals and accents ignored). <b>Fuzzy</b>: exact matches, plus the near misses described below. Search at least one field.</small>
					{@render examples(['Title set to Fuzzy: "grocreies" finds a note titled "Groceries"', 'Tags set to Exact: "vegetarian" finds a note tagged "vegetarian"'], ['Title set to Exact: "grocreies" finds nothing there (but "groceries" does)', 'Tags set to Exact: "vegitarian" does not find a note tagged "vegetarian"'])}
				</div>
				<table>
					<thead><tr><th scope="col"><span class="sr">Field</span></th>{#each modes as m (m.value)}<th scope="col">{m.label}</th>{/each}</tr></thead>
					<tbody>
						{#each fields as f (f.key)}
							<tr role="radiogroup" aria-label="How to search the {f.label.toLowerCase()}">
								<th scope="row">{f.label}</th>
								{#each modes as m (m.value)}
									<td><input type="radio" name="fz-{f.key}" aria-label="{m.label} search in the {f.label.toLowerCase()}" checked={o[f.key] === m.value} disabled={m.value === 'off' && othersOff(f.key)} onchange={() => prefs.setFuzzyOptions({ [f.key]: m.value })} /></td>
								{/each}
							</tr>
						{/each}
					</tbody>
				</table>
			</div>

			<h4 class="grp">Typos <span>for fields set to Fuzzy</span></h4>
			<div class="opt">
				<label for="fz-edits"><strong>Typos allowed per word{#if !anyFuzzy && o.maxEdits > 0} <span class="why">(No field is set to Fuzzy yet, so typos are not looked for.)</span>{/if}</strong><small>A word counts as a near miss if it is this many edits away from a word in the note. An edit is a missing, extra or wrong letter, or two letters swapped. Example: "grocreies" finds "Groceries" with 1; "grcoreies" needs 2. Higher finds more, but also more wrong results.</small>{@render examples(['With 1 edit: "grocreies" finds "Groceries" (two letters swapped)', 'With 2 edits: "grcoreies" finds "Groceries" (two swaps)'], ['With 1 edit: "grcoreies" does not find "Groceries"'])}</label>
				<select id="fz-edits" value={String(o.maxEdits)} onchange={(e) => prefs.setFuzzyOptions({ maxEdits: +e.currentTarget.value })}>
					<option value="0">None (off)</option>
					<option value="1">1 edit</option>
					<option value="2">2 edits</option>
				</select>
			</div>
			<div class="opt nested" class:off={!!typoLenWhy}>
				<label for="fz-typo-len"><strong>Only for words of at least{#if typoLenWhy} <span class="why" id="fz-typo-len-why">({typoLenWhy})</span>{/if}</strong><small>Short words are not checked for typos, because nearly every short word is one edit from another ("cut" and "cat"). Words shorter than this must be spelled right.</small>{@render examples(['With 4 letters: "cuts" finds "Cats"'], ['With 4 letters: "cut" does not find "Cat" (too short for a typo)'])}</label>
				<span class="num"><input id="fz-typo-len" type="number" min={fuzzyLimits.minTypoLength.min} max={fuzzyLimits.minTypoLength.max} value={o.minTypoLength} disabled={!!typoLenWhy} aria-describedby="fz-typo-len-why" onchange={(e) => prefs.setFuzzyOptions({ minTypoLength: +e.currentTarget.value })} /> letters</span>
			</div>
			<div class="opt nested" class:off={!!bodyWhy}>
				<label for="fz-body"><strong>Look for typos in the first{#if bodyWhy} <span class="why" id="fz-body-why">({bodyWhy})</span>{/if}</strong><small>Typos in the body are only looked for in this much of the note's text, which keeps search fast with many large notes. Exact words are found anywhere in the note, however long it is.</small>{@render examples(['With 4000: "needel" finds "needle" 200 characters into a note', 'With 4000: "needle" finds it even 20,000 characters in'], ['With 4000: "needel" does not find "needle" 6,000 characters in'])}</label>
				<span class="num"><input id="fz-body" type="number" step="500" min={fuzzyLimits.bodyLimit.min} max={fuzzyLimits.bodyLimit.max} value={o.bodyLimit} disabled={!!bodyWhy} aria-describedby="fz-body-why" onchange={(e) => prefs.setFuzzyOptions({ bodyLimit: +e.currentTarget.value })} /> characters</span>
			</div>

			<h4 class="grp">Abbreviations <span>titles set to Fuzzy only</span></h4>
			<div class="opt" class:off={!!initialsWhy}>
				<label class="check" for="fz-subseq"><input id="fz-subseq" type="checkbox" checked={o.subsequence} disabled={!!initialsWhy} aria-describedby="fz-subseq-why" onchange={(e) => prefs.setFuzzyOptions({ subsequence: e.currentTarget.checked })} /><span><strong>Find a title from its initials{#if initialsWhy} <span class="why" id="fz-subseq-why">({initialsWhy})</span>{/if}</strong><small>Type the first letters of the words in a title: "jpwb" finds "Joplin WebUI". The letters must be in order, the first one must start a word, and they must be close together (within 3 times the length of what you typed), so a long title is not matched just because it happens to contain the letters.</small>{@render examples(['"jpwb" finds "Joplin WebUI"'], ['"pasta" does not find "Easy Weeknight Chicken Parmesan with Garlic Butter Sauce" (the letters are there in order, but spread over the whole title)', '"opwb" does not find "Joplin WebUI" (starts in the middle of a word)'])}</span></label>
			</div>
			<div class="opt nested" class:off={!!initialsLenWhy}>
				<label for="fz-sub-len"><strong>Only for searches of at least{#if initialsLenWhy} <span class="why" id="fz-sub-len-why">({initialsLenWhy})</span>{/if}</strong><small>Very short searches would match too many titles.</small>{@render examples(['With 3 letters: "jpr" finds "Joplin Press"'], ['With 3 letters: "jp" does not find "Joplin Press" (too short)'])}</label>
				<span class="num"><input id="fz-sub-len" type="number" min={fuzzyLimits.minSubsequenceLength.min} max={fuzzyLimits.minSubsequenceLength.max} value={o.minSubsequenceLength} disabled={!!initialsLenWhy} aria-describedby="fz-sub-len-why" onchange={(e) => prefs.setFuzzyOptions({ minSubsequenceLength: +e.currentTarget.value })} /> letters</span>
			</div>

			<button class="btn" disabled={JSON.stringify(o) === JSON.stringify(defaultFuzzyOptions)} onclick={() => prefs.setFuzzyOptions(defaultFuzzyOptions)}>Reset to defaults</button>
		</fieldset>
	{/if}
</section>

<style>
	.toggle { display: flex; gap: 0.8rem; align-items: flex-start; padding: 0.9rem 1rem; border: 1px solid var(--border); border-radius: var(--radius); background: var(--bg); cursor: pointer; }
	.toggle + .toggle { margin-top: 0.7rem; }
	.sub { margin: 0.5rem 0 0 1.2rem; padding: 0.2rem 0 0 1rem; border: 0; border-left: 2px solid var(--border); display: grid; gap: 0.2rem; justify-items: start; }
	.sub legend { padding: 0; margin-left: 1rem; font-size: 0.8rem; font-weight: 600; color: var(--muted); text-transform: uppercase; letter-spacing: 0.04em; }
	.opt { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.4rem 1rem; width: 100%; padding: 0.55rem 0; }
	.opt + .opt { border-top: 1px solid var(--border); }
	.opt > label { display: grid; gap: 0.15rem; flex: 1 1 18rem; min-width: 0; }
	.opt small { color: var(--muted); line-height: 1.5; }
	/* An option that only applies when the one above it is on. */
	.opt + .opt.nested { width: calc(100% - 1.4rem); margin-left: 1.4rem; padding-left: 0.9rem; border-top: 0; border-left: 2px solid var(--border); }
	/* Dim a disabled option, but not the note that says what to change to enable it. */
	.opt.off > label > strong, .opt.off .check > span > strong { color: var(--muted); }
	.opt.off small, .opt.off .ex, .opt.off .num { opacity: 0.55; }
	.opt .check { display: flex; gap: 0.8rem; align-items: flex-start; cursor: pointer; }
	.opt .check input { margin-top: 0.2rem; width: 1.05rem; height: 1.05rem; accent-color: var(--accent); }
	.opt .check span { display: grid; gap: 0.15rem; }
	.fine { margin: 0.7rem 0 0; font-size: 0.82rem; color: var(--muted); line-height: 1.6; }
	.grp { margin: 0.9rem 0 0; font-size: 0.85rem; font-weight: 650; }
	.grp span { font-weight: 400; color: var(--muted); }
	/* Inline, to the right of the option's name (not a block of its own, which .check span would make it). */
	.opt strong .why { display: inline; margin-left: 0.3rem; font-size: 0.8em; font-weight: 500; color: light-dark(#b45309, #fb923c); }
	.ex { display: grid; gap: 0.1rem; margin-top: 0.3rem; font-size: 0.8rem; color: var(--text-soft); line-height: 1.5; }
	.ex b { margin-right: 0.35rem; font-weight: 650; }
	.ex .yes b { color: var(--accent-text); }
	.ex .no b { color: var(--danger); }
	.fields { align-items: flex-start; }
	.fields .what { display: grid; gap: 0.15rem; flex: 1 1 18rem; min-width: 0; }
	.fields table { border-collapse: collapse; font-size: 0.85rem; }
	.fields th, .fields td { padding: 0.2rem 0.9rem; text-align: center; font-weight: 600; }
	.fields tbody th { text-align: left; padding-left: 0; font-weight: 500; }
	.fields input { width: 1.05rem; height: 1.05rem; margin: 0; accent-color: var(--accent); }
	.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
	.num { display: inline-flex; align-items: center; gap: 0.4rem; color: var(--muted); font-size: 0.85rem; white-space: nowrap; }
	.num input, .opt select { padding: 0.3rem 0.5rem; border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--bg); color: var(--text); font: inherit; font-size: 0.9rem; }
	.num input { width: 5.5rem; }
	.btn:disabled { opacity: 0.5; cursor: default; }
	.toggle input { margin-top: 0.2rem; width: 1.05rem; height: 1.05rem; accent-color: var(--accent); }
	.toggle span { display: grid; gap: 0.2rem; }
	.toggle small { color: var(--muted); line-height: 1.6; }
	.btn { display: inline-flex; align-items: center; justify-content: center; padding: 0.3rem 0.75rem; border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--surface-raised); font-size: 0.85rem; font-weight: 550; }
	.btn:hover { background: var(--hover); }

	.choices { display: grid; grid-template-columns: repeat(auto-fit, minmax(8.5rem, 1fr)); gap: 0.7rem; }
	.choice { display: grid; justify-items: start; gap: 0.15rem; padding: 0.9rem 1rem; border: 1px solid var(--border); border-radius: var(--radius); background: var(--bg); text-align: left; transition: border-color 0.12s, background 0.12s; }
	.choice :global(svg) { color: var(--muted); margin-bottom: 0.3rem; }
	.choice small { color: var(--muted); }
	.choice:hover { border-color: var(--muted); }
	.choice.on { border-color: var(--accent); background: var(--accent-soft); box-shadow: 0 0 0 1px var(--accent); }
	.choice.on :global(svg) { color: var(--accent); }
</style>
