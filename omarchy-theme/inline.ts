/** Restore just the declarations we replaced, and only if nobody has changed them since. */
export function applyColours(style: CSSStyleDeclaration, tokens: Readonly<Record<string, string>>): () => void {
	const previous = Object.entries(tokens).map(([name, value]) => {
		const before = style.getPropertyValue(name);
		const priority = style.getPropertyPriority(name);
		style.setProperty(name, value);
		return { name, value, before, priority };
	});
	return () => {
		for (const { name, value, before, priority } of previous) {
			if (style.getPropertyValue(name) !== value || style.getPropertyPriority(name)) continue;
			if (before) style.setProperty(name, before, priority);
			else style.removeProperty(name);
		}
	};
}
