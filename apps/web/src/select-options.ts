import { Children, Fragment, isValidElement, type ReactNode } from 'react';

/** A short label under an option: green for good news, amber for something to confirm, blue for the app's own pick. */
export interface SelectTag {
  text: string;
  tone: 'good' | 'warn' | 'info';
}

/** What <Opt> takes: one option with its name, price and notes in their own places. */
export interface OptProps {
  value: string;
  /** The name, in bold. */
  title: string;
  /** Second line, smaller. */
  detail?: string;
  /** Right side: price, with the price per unit under it. */
  price?: string;
  unitPrice?: string;
  tags?: SelectTag[];
  disabled?: boolean;
}

/** An option for <Select> with separate name, price and notes. Plain <option> works too. Read by Select, never drawn itself. */
export function Opt(_props: OptProps): null {
  return null;
}

export interface SelectOption extends OptProps {
  /** Everything the option says, for searching and for the closed box. */
  text: string;
  group?: string;
  rich: boolean;
}

export function textOf(node: ReactNode): string {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  return isValidElement<{ children?: ReactNode }>(node) ? textOf(node.props.children) : '';
}

/** The options inside a <Select>: <option>, <Opt>, and either of them inside <optgroup>. */
export function readOptions(children: ReactNode, group?: string): SelectOption[] {
  const out: SelectOption[] = [];
  Children.forEach(children, (child) => {
    if (!isValidElement<Record<string, unknown>>(child)) return;
    const props = child.props;
    const inner = props.children as ReactNode;
    if (child.type === Fragment) out.push(...readOptions(inner, group));
    else if (child.type === 'optgroup') out.push(...readOptions(inner, props.label as string));
    else if (child.type === Opt) {
      const o = props as unknown as OptProps;
      const text = [o.title, o.detail, o.price, o.unitPrice, ...(o.tags ?? []).map((t) => t.text)].filter(Boolean).join(' · ');
      out.push({ ...o, text, group, rich: true });
    } else if (child.type === 'option') {
      const text = textOf(inner).replace(/\s+/g, ' ').trim();
      // "Q-0012 · Best · ₱450,000" reads better as a name with its details under it.
      const [title = '', ...rest] = text.split(' · ');
      out.push({
        value: props.value == null ? text : String(props.value),
        title,
        detail: rest.join(' · ') || undefined,
        disabled: !!props.disabled,
        text,
        group,
        rich: false,
      });
    }
  });
  return out;
}

/** The option the box shows. Like a browser dropdown: a value that is not listed shows the first option that can be picked. */
export function currentOption(options: SelectOption[], value: string): SelectOption | undefined {
  return options.find((o) => o.value === value) ?? options.find((o) => !o.disabled);
}

/** Options that contain every typed word, in any order. */
export function searchOptions(options: SelectOption[], query: string): SelectOption[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return options;
  return options.filter((o) => {
    const hay = `${o.text} ${o.group ?? ''}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

/** Next option that can be picked, from `from` in direction `step`; stays put at the ends. */
export function moveActive(options: SelectOption[], from: number, step: 1 | -1): number {
  for (let i = from + step; i >= 0 && i < options.length; i += step) if (!options[i]!.disabled) return i;
  return from;
}
