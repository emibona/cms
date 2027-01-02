import { translate, type EmbedConsent, type SiteStrings, type Translate } from "@oxleaf/core";
import type {
  BlockAttrs,
  BlockHandle,
  BlockOf,
  ContentTypeHandle,
  LeafData,
  LeafProps,
  NotFoundProps,
  RichTextMarkType,
  RichTextNodeType,
  RichTextTreeNode,
  SiteProps,
} from "@oxleaf/core";
import {
  createContext,
  use,
  useContext,
  useMemo,
  useState,
  type ComponentType,
  type JSX,
  type ReactNode,
} from "react";

type Props = LeafProps | NotFoundProps;

/** What a block component gets: the block, and the attributes it spreads on its root element. */
export interface BlockComponentProps<H extends BlockHandle = BlockHandle> {
  block: BlockOf<H>;
  attrs: BlockAttrs;
}

/** Components that render rich text nodes or marks instead of the default elements. */
export interface RichTextComponents {
  nodes?: Partial<
    Record<RichTextNodeType, ComponentType<{ node: RichTextTreeNode; children?: ReactNode }>>
  >;
  marks?: Partial<
    Record<RichTextMarkType, ComponentType<{ mark: RichTextTreeNode; children?: ReactNode }>>
  >;
}

/** The props of `OxleafProvider`. */
export interface OxleafProviderProps extends RichTextComponents {
  /** The current page's props. */
  value: Props;
  /** Resolved interface strings for the current site. */
  strings?: SiteStrings;
  /** Block type handle to component. */
  blocks?: Record<string, ComponentType<BlockComponentProps<any>>>;
  /** Asked before `OxleafEmbed` loads a provider's player, unless it has a `consent` of its own. */
  embedConsent?: EmbedConsent;
  children?: ReactNode;
}

/** What the hooks read of a page: its props, null on a page without them, and its strings. */
export interface OxleafPage {
  value: Props | null;
  strings?: SiteStrings;
}

/** What the provider gives the Oxleaf components and hooks below it. */
export interface OxleafContextValue {
  /**
   * A hook that returns the page being rendered, when an entry knows it better than the provider
   * does (the Inertia entry reads its page). It returns null where the entry renders no page.
   */
  usePage: (() => OxleafPage | null) | null;
  blocks: Record<string, ComponentType<BlockComponentProps<any>>>;
  embedConsent?: EmbedConsent;
  nodes: NonNullable<RichTextComponents["nodes"]>;
  marks: NonNullable<RichTextComponents["marks"]>;
  /** The block types a missing component was reported for. */
  warned: Set<string>;
}

export const OxleafContext = createContext<OxleafContextValue | null>(null);

/** The provider's own page. It changes on every visit, so it is apart from `OxleafContext`. */
const OxleafPageContext = createContext<OxleafPage>({ value: null });

/** The provider's context in the current component, or null. */
export function useOxleafContext(): OxleafContextValue | null {
  return useContext(OxleafContext);
}

/** A provider with a page source of its own: what `OxleafProvider` and the Inertia entry render. */
export function OxleafScope({
  value,
  strings,
  usePage = null,
  blocks,
  embedConsent,
  nodes,
  marks,
  children,
}: Omit<OxleafProviderProps, "value"> &
  OxleafPage & { usePage?: OxleafContextValue["usePage"] }): JSX.Element {
  const [warned] = useState(() => new Set<string>());
  const page = useMemo<OxleafPage>(() => ({ value, strings }), [value, strings]);
  const context = useMemo<OxleafContextValue>(
    () => ({
      usePage,
      blocks: blocks ?? {},
      embedConsent,
      nodes: nodes ?? {},
      marks: marks ?? {},
      warned,
    }),
    [usePage, blocks, embedConsent, nodes, marks, warned],
  );
  return (
    <OxleafContext value={context}>
      <OxleafPageContext value={page}>{children}</OxleafPageContext>
    </OxleafContext>
  );
}

/**
 * Gives the components and hooks below it the current page's props (`value`) and the site's
 * components: `blocks` by block type handle, and `nodes` and `marks` for rich text.
 */
export function OxleafProvider(props: OxleafProviderProps): JSX.Element {
  return <OxleafScope {...props} />;
}

function useCurrentPage(): OxleafPage {
  const context = useContext(OxleafContext);
  if (context === null) throw new Error("@oxleaf/react: render inside <OxleafProvider> first");
  // Only a component without a page of the entry reads the provider's, so a visit does not render
  // the others a second time.
  return context.usePage?.() ?? use(OxleafPageContext);
}

function hasLeaf(props: Props | null): props is LeafProps {
  return typeof props === "object" && props !== null && "leaf" in props;
}

/** Get `t(key, args)` for the site of the current render, including SSR and not-found pages. */
export function useStrings(): Translate {
  const { strings } = useCurrentPage();
  return (key, args) => translate(strings, key, args);
}

/** The props of the current page; it throws on a page without a leaf, such as the not-found page. */
export function useLeaf<H extends ContentTypeHandle = ContentTypeHandle>(): LeafProps<H> {
  const { value } = useCurrentPage();
  if (!hasLeaf(value)) throw new Error("@oxleaf/react: this page has no leaf");
  return value as unknown as LeafProps<H>;
}

/** The layout leaf registered under `key`, or null when it is not registered or has no leaf. */
export function useLayoutLeaf<H extends ContentTypeHandle = ContentTypeHandle>(
  key: string,
): LeafData<H> | null {
  const layout = useCurrentPage().value?.layout;
  const entry =
    typeof layout === "object" && layout !== null && Object.hasOwn(layout, key)
      ? layout[key]
      : null;
  return (entry ?? null) as LeafData<H> | null;
}

/** The site of the current page; it throws on a page without Oxleaf props. */
export function useSite(): SiteProps {
  const { value } = useCurrentPage();
  if (!value) throw new Error("@oxleaf/react: this page has no Oxleaf props");
  return value.site;
}
