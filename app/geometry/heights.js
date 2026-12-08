class PrefixSums {
  constructor(values) {
    this.tree = new Float64Array(values.length + 1);
    for (let i = 1; i < this.tree.length; i++) {
      this.tree[i] += values[i - 1];
      const parent = i + (i & -i);
      if (parent < this.tree.length) this.tree[parent] += this.tree[i];
    }
  }

  add(index, delta) {
    for (let i = index + 1; i < this.tree.length; i += i & -i) {
      this.tree[i] += delta;
    }
  }

  prefix(count) {
    let sum = 0;
    for (let i = count; i > 0; i -= i & -i) {
      sum += this.tree[i];
    }
    return sum;
  }

  containing(pixel) {
    let index = 0;
    let sum = 0;
    let bit = 1;
    while (bit * 2 < this.tree.length) bit *= 2;
    while (bit > 0) {
      const next = index + bit;
      if (next < this.tree.length && sum + this.tree[next] <= pixel) {
        sum += this.tree[next];
        index = next;
      }
      bit >>= 1;
    }
    return Math.min(index, this.tree.length - 2);
  }
}

function wrappedLines(text, columns) {
  let lines = 1;
  let used = 0;
  for (const word of text.split(/\s+/u)) {
    const length = Array.from(word).length;
    if (used && used + length + 1 > columns) {
      lines++;
      used = 0;
    }
    used += length + (used ? 1 : 0);
    if (used > columns) {
      lines += Math.floor((used - 1) / columns);
      used = 1 + ((used - 1) % columns);
    }
  }
  return lines;
}

export function estimateBlock(block, width, expanded = false) {
  const columns = Math.max(8, Math.floor((width - 72) / 8.2));
  let height = 64 + 29 * wrappedLines(block.title, Math.max(8, Math.floor(columns * .76)));
  for (const text of block.paragraphs) {
    height += 12 + 23 * wrappedLines(text, columns);
  }
  if (block.kind === 'table') {
    const cellColumns = Math.max(5, Math.floor(columns / block.columns.length) - 2);
    height += 36;
    for (const row of block.rows) {
      const lines = Math.max(...row.map(cell => wrappedLines(cell, cellColumns)));
      height += 17 + 20 * lines;
    }
  }
  if (block.kind === 'procedure') {
    for (const step of block.steps) {
      height += 38 + 22 * wrappedLines(step.detail, Math.max(5, columns - 6));
    }
  }
  if (block.kind === 'record') {
    height += 48;
    if (expanded) {
      for (const text of block.notes) {
        height += 12 + 22 * wrappedLines(text, Math.max(5, columns - 6));
      }
    }
  }
  return height;
}

export class HeightIndex {
  constructor(catalog, width, expanded) {
    this.catalog = catalog;
    this.epoch = 0;
    this.observations = new Map();
    this.reset(width, expanded);
  }

  cacheKey(index, open) {
    return this.width + '|' + index + '|' + (open ? 1 : 0);
  }

  reset(width, expanded) {
    this.width = Math.max(1, width);
    this.expanded = expanded instanceof Set ? expanded : new Set(expanded ?? []);
    this.heights = Float64Array.from(this.catalog.entries, entry =>
      estimateBlock(entry.block, this.width, this.expanded.has(entry.key)));
    this.known = new Uint8Array(this.heights.length);
    let measured = 0;
    for (let index = 0; index < this.heights.length; index++) {
      const observed = this.observations.get(
        this.cacheKey(index, this.expanded.has(this.catalog.at(index).key)));
      if (observed === undefined) continue;
      this.heights[index] = observed;
      this.known[index] = 1;
      measured++;
    }
    this.sums = new PrefixSums(this.heights);
    this.measured = measured;
    this.epoch++;
  }

  get total() {
    return this.sums.prefix(this.heights.length);
  }

  top(index) {
    const count = Math.min(Math.max(0, index), this.heights.length);
    return this.sums.prefix(Math.trunc(count));
  }

  locate(pixel) {
    return this.sums.containing(Math.max(0, pixel));
  }

  accept(index, height, open = false) {
    if (!Number.isInteger(index) || index < 0 || index >= this.heights.length) return null;
    if (!Number.isFinite(height) || height < 1) return null;
    const currentlyOpen = this.expanded.has(this.catalog.at(index).key);
    if (Boolean(open) !== currentlyOpen) return null;
    const key = this.cacheKey(index, currentlyOpen);
    const first = !this.known[index];
    const previous = this.heights[index];
    const delta = height - previous;
    if (first) {
      this.known[index] = 1;
      this.measured++;
    } else if (Math.abs(delta) < 0.015625) {
      this.observations.set(key, height);
      return null;
    }
    this.heights[index] = height;
    this.sums.add(index, delta);
    this.observations.set(key, height);
    return { index, first, previous, height, delta };
  }
}
