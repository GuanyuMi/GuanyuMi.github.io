// Measure at the same fixed A4 width used by the preview and PDF export.
export const paginateResume = (source: HTMLElement, target: HTMLElement) => {
  const sourceContent = source.querySelector<HTMLElement>('.resume-content');
  if (!sourceContent) return;
  const styles = getComputedStyle(source);
  const availableHeight = source.clientHeight - parseFloat(styles.paddingTop) - parseFloat(styles.paddingBottom);
  const probe = source.cloneNode(false) as HTMLElement;
  const content = sourceContent.cloneNode(false) as HTMLElement;
  probe.append(content);
  source.parentElement!.append(probe);
  const pages: HTMLElement[] = [];
  const fits = () => content.getBoundingClientRect().height <= availableHeight - 1;
  const finishPage = () => {
    if (!content.children.length) return;
    const page = probe.cloneNode(true) as HTMLElement;
    page.removeAttribute('aria-hidden');
    pages.push(page);
    content.replaceChildren();
  };

  // Split unusually long entries at their existing paragraph/list boundaries.
  // Repeating the entry header keeps the continuation understandable.
  const split = (node: Node, test: (part: Node) => boolean): Node[] => {
    if (test(node)) return [node.cloneNode(true)];
    if (node.nodeType === Node.TEXT_NODE) {
      const letters = Array.from(node.textContent ?? '');
      const parts: Node[] = [];
      while (letters.length) {
        let low = 1;
        let high = letters.length;
        while (low < high) {
          const middle = Math.ceil((low + high) / 2);
          if (test(document.createTextNode(letters.slice(0, middle).join('')))) low = middle;
          else high = middle - 1;
        }
        parts.push(document.createTextNode(letters.splice(0, low).join('')));
      }
      return parts;
    }
    const children = Array.from(node.childNodes).filter((child) => child.nodeType !== Node.TEXT_NODE || child.textContent?.trim());
    if (!children.length) return [node.cloneNode(true)];
    const prefixes: Node[] = [];
    while (children[0] instanceof HTMLElement && children[0].matches('.resume-item-header, .experience-project-title, .project-link')) {
      prefixes.push(children.shift()!);
    }
    const fresh = () => {
      const part = node.cloneNode(false);
      prefixes.forEach((prefix) => part.appendChild(prefix.cloneNode(true)));
      return part;
    };
    const parts: Node[] = [];
    let part = fresh();
    let hasBody = false;
    for (const child of children) {
      const copy = child.cloneNode(true);
      part.appendChild(copy);
      if (test(part)) { hasBody = true; continue; }
      part.removeChild(copy);
      if (hasBody) { parts.push(part); part = fresh(); hasBody = false; }
      const fragments = split(child, (fragment) => {
        const candidate = fresh();
        candidate.appendChild(fragment.cloneNode(true));
        return test(candidate);
      });
      fragments.forEach((fragment, index) => {
        part.appendChild(fragment);
        hasBody = true;
        if (index < fragments.length - 1) { parts.push(part); part = fresh(); hasBody = false; }
      });
    }
    if (hasBody || !parts.length) parts.push(part);
    return parts;
  };

  for (const block of Array.from(sourceContent.children)) {
    if (!block.matches('.resume-section')) {
      const copy = block.cloneNode(true);
      content.appendChild(copy);
      if (!fits() && content.children.length > 1) { content.removeChild(copy); finishPage(); content.appendChild(copy); }
      continue;
    }
    const heading = block.querySelector('.resume-section-heading');
    let section: HTMLElement | null = null;
    const newSection = () => {
      const result = block.cloneNode(false) as HTMLElement;
      if (heading) result.append(heading.cloneNode(true));
      content.append(result);
      return result;
    };
    const entries = Array.from(block.children).filter((child) => child !== heading);
    for (const entry of entries) {
      section ??= newSection();
      const copy = entry.cloneNode(true);
      section.append(copy);
      if (fits()) continue;
      section.removeChild(copy);
      if (section.children.length === (heading ? 1 : 0)) { section.remove(); section = null; }
      const existing = Array.from(content.childNodes);
      const emptyPageEntry = block.cloneNode(false) as HTMLElement;
      if (heading) emptyPageEntry.append(heading.cloneNode(true));
      emptyPageEntry.append(copy.cloneNode(true));
      content.replaceChildren(emptyPageEntry);
      const fitsEmptyPage = fits();
      content.replaceChildren(...existing);
      // A very long first entry can start below the personal header instead of
      // leaving an otherwise empty first page. Other entries move as a whole.
      if (content.children.length && (section || fitsEmptyPage || content.getBoundingClientRect().height > availableHeight / 2)) finishPage();
      section = newSection();
      section.append(copy);
      if (fits()) continue;
      section.removeChild(copy);
      const fragments = split(entry, (part) => {
        section!.replaceChildren(...(heading ? [heading.cloneNode(true)] : []), part.cloneNode(true));
        return fits();
      });
      section.replaceChildren(...(heading ? [heading.cloneNode(true)] : []));
      fragments.forEach((fragment, index) => {
        if (index) { finishPage(); section = newSection(); }
        section!.append(fragment);
      });
    }
  }
  finishPage();
  probe.remove();
  target.replaceChildren(...pages);
};
