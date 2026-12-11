"use client";
import { useEffect, useState, useRef } from "react";
import {
  BlockNoteSchema,
  defaultBlockSpecs,
  defaultStyleSpecs,
  filterSuggestionItems,
  type PartialBlock,
} from "@blocknote/core";
import {
  BasicTextStyleButton,
  createReactStyleSpec,
  useEditorState,
  BlockNoteViewEditor,
  FilePanelController,
  UploadTab,
  useComponentsContext,
  useBlockNoteEditor,
  type FilePanelProps,
  createReactBlockSpec,
  useCreateBlockNote,
  SuggestionMenuController,
  getDefaultReactSlashMenuItems,
} from "@blocknote/react";
import { Popover } from "@mantine/core";
import { ActionIcon } from "./action-icon";
import type { ReactNode } from "react";
import { BlockNoteView } from "@blocknote/mantine";
import { imageURL, putImage, importImage } from "@/lib/local";
import { sameDocument, type Block } from "@/lib/model";
import "@blocknote/core/fonts/inter.css";
import "@blocknote/mantine/style.css";
function MermaidPreview({ code }: { code: string }) {
  const [src, setSrc] = useState(""),
    [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const { default: mermaid } = await import("mermaid");
          mermaid.initialize({
            startOnLoad: false,
            securityLevel: "strict",
            maxTextSize: 20000,
            suppressErrorRendering: true,
          });
          const { svg } = await mermaid.render(
            `diagram-${crypto.randomUUID()}`,
            code,
          );
          if (alive) {
            setSrc(
              URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" })),
            );
            setError("");
          }
        } catch {
          if (alive) {
            setSrc("");
            setError("Diagram could not render. Check the Mermaid source.");
          }
        }
      })();
    }, 400);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [code]);
  useEffect(
    () => () => {
      if (src) URL.revokeObjectURL(src);
    },
    [src],
  );
  // An image document cannot execute SVG scripts or navigate the parent app.
  return (
    <>
      {src && <img className="diagram" src={src} alt="Mermaid diagram" />}
      {error && <p role="alert">{error}</p>}
    </>
  );
}
const mermaidBlock = createReactBlockSpec(
  {
    type: "mermaid",
    propSchema: { code: { default: "graph TD\n  Idea --> Note" } },
    content: "none",
  },
  {
    render: ({ block, editor }) => (
      <div className="mermaid-block" contentEditable={false}>
        <label>
          Mermaid diagram
          <textarea
            aria-label="Mermaid source"
            value={block.props.code}
            readOnly={!editor.isEditable}
            onChange={(e) =>
              editor.updateBlock(block, { props: { code: e.target.value } })
            }
          />
        </label>
        <MermaidPreview code={block.props.code} />
      </div>
    ),
  },
);
const { audio: _, video: __, file: ___, ...coreBlocks } = defaultBlockSpecs;
const fontSizes = [12, 14, 16, 18, 20, 24, 28, 32];
const fontSize = createReactStyleSpec(
  { type: "fontSize", propSchema: "string" },
  {
    render: ({ value, contentRef }) => (
      <span
        ref={contentRef}
        style={{
          fontSize: fontSizes.includes(Number(value))
            ? `${Number(value)}px`
            : undefined,
        }}
      />
    ),
  },
);
const schema = BlockNoteSchema.create({
  blockSpecs: { ...coreBlocks, mermaid: mermaidBlock() },
  styleSpecs: { ...defaultStyleSpecs, fontSize },
});
function EditorTools() {
  const editor = useBlockNoteEditor<
    typeof schema.blockSchema,
    typeof schema.inlineContentSchema,
    typeof schema.styleSchema
  >();
  const [popup, setPopup] = useState<string | null>(null);
  const strip = useRef<HTMLDivElement>(null);
  const state = useEditorState({
    editor,
    selector: ({ editor }) => ({
      styles: editor.getActiveStyles(),
      block: editor.getTextCursorPosition().block,
    }),
  });
  useEffect(() => {
    const viewport = window.visualViewport;
    const position = () => {
      if (strip.current)
        strip.current.style.bottom = `${Math.max(0, window.innerHeight - (viewport?.height || window.innerHeight) - (viewport?.offsetTop || 0))}px`;
    };
    position();
    viewport?.addEventListener("resize", position);
    viewport?.addEventListener("scroll", position);
    return () => {
      viewport?.removeEventListener("resize", position);
      viewport?.removeEventListener("scroll", position);
    };
  }, []);
  function blocks() {
    return (
      editor.getSelection()?.blocks || [editor.getTextCursorPosition().block]
    );
  }
  function blockType(
    type:
      | "paragraph"
      | "heading"
      | "checkListItem"
      | "bulletListItem"
      | "numberedListItem",
    level: 1 | 2 | 3 = 1,
  ) {
    const selected = blocks().filter((block) => Array.isArray(block.content));
    editor.focus();
    for (const block of selected) {
      if (type === "heading")
        editor.updateBlock(block, { type, props: { level } });
      else editor.updateBlock(block, { type });
    }
  }
  function popover(
    name: string,
    label: string,
    icon: ReactNode,
    choices: ReactNode,
  ) {
    return (
      <Popover
        opened={popup === name}
        onChange={(opened) => setPopup(opened ? name : null)}
        position="top"
        floatingStrategy="fixed"
        offset={12}
        withinPortal
        trapFocus
        returnFocus={false}
        middlewares={{ flip: false, shift: true }}
        transitionProps={{
          transition: {
            in: { opacity: 1, transform: "scale(1)" },
            out: { opacity: 0, transform: "scale(.96)" },
            common: { transformOrigin: "bottom center" },
            transitionProperty: "transform, opacity",
          },
          duration: 140,
        }}
      >
        <Popover.Target>
          <button
            aria-label={label}
            title={label}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setPopup(popup === name ? null : name)}
          >
            {icon}
          </button>
        </Popover.Target>
        <Popover.Dropdown className="editor-tool-popup" aria-label={label}>
          <div className="tool-choices" onClick={() => setPopup(null)}>
            {choices}
          </div>
        </Popover.Dropdown>
      </Popover>
    );
  }
  return (
    <div ref={strip} className="editor-toolbar">
      <div
        className="editor-tool-row"
        role="toolbar"
        aria-label="Text formatting"
        onMouseDown={(e) => {
          if ((e.target as Element).closest("button")) e.preventDefault();
        }}
      >
        <button
          aria-label="Undo"
          title="Undo"
          onClick={() => {
            editor.focus();
            editor.undo();
          }}
        >
          <ActionIcon name="undo" />
        </button>
        <button
          aria-label="Redo"
          title="Redo"
          onClick={() => {
            editor.focus();
            editor.redo();
          }}
        >
          <ActionIcon name="redo" />
        </button>
        <span className="tool-divider" />
        {popover(
          "type",
          "Text style",
          <span className="text-style-icon">Aa</span>,
          (
            [
              ["Body", 0],
              ["Heading 1", 1],
              ["Heading 2", 2],
              ["Heading 3", 3],
            ] as const
          ).map(([label, level]) => (
            <button
              key={label}
              aria-pressed={
                level
                  ? state.block.type === "heading" &&
                    state.block.props.level === level
                  : state.block.type === "paragraph"
              }
              onClick={() =>
                blockType(level ? "heading" : "paragraph", level || 1)
              }
            >
              {label}
            </button>
          )),
        )}
        {popover(
          "size",
          "Font size",
          <span className="font-size-value">
            {state.styles.fontSize || "16"}
          </span>,
          fontSizes.map((size) => (
            <button
              key={size}
              aria-pressed={Number(state.styles.fontSize || 16) === size}
              onClick={() => {
                editor.focus();
                editor.addStyles({ fontSize: String(size) });
              }}
            >
              {size} px
            </button>
          )),
        )}
        <BasicTextStyleButton basicTextStyle="bold" />
        <BasicTextStyleButton basicTextStyle="italic" />
        <BasicTextStyleButton basicTextStyle="underline" />
        {popover(
          "color",
          "Font color",
          <span
            className="font-color-icon"
            style={{
              borderColor: String(state.styles.textColor || "currentColor"),
            }}
          >
            A
          </span>,
          <div className="font-color-grid">
            {[
              ["Default", "default"],
              ["Gray", "#6b7280"],
              ["Red", "#c43e3e"],
              ["Orange", "#b65c16"],
              ["Green", "#28714b"],
              ["Blue", "#2563b0"],
              ["Purple", "#7c3eb3"],
              ["Pink", "#b83278"],
            ].map(([label, color]) => (
              <button
                key={label}
                aria-label={label}
                title={label}
                aria-pressed={(state.styles.textColor || "default") === color}
                onClick={() => {
                  editor.focus();
                  editor.addStyles({ textColor: color });
                }}
              >
                <span
                  style={{
                    background: color === "default" ? "var(--ink)" : color,
                  }}
                />
              </button>
            ))}
          </div>,
        )}
        <span className="tool-divider" />
        <button
          aria-label="Checkbox list"
          title="Checkbox list"
          aria-pressed={state.block.type === "checkListItem"}
          onClick={() =>
            blockType(
              state.block.type === "checkListItem"
                ? "paragraph"
                : "checkListItem",
            )
          }
        >
          <ActionIcon name="checklist" />
        </button>
        <button
          aria-label="Bulleted list"
          title="Bulleted list"
          aria-pressed={state.block.type === "bulletListItem"}
          onClick={() =>
            blockType(
              state.block.type === "bulletListItem"
                ? "paragraph"
                : "bulletListItem",
            )
          }
        >
          <ActionIcon name="bullets" />
        </button>
        <button
          aria-label="Numbered list"
          title="Numbered list"
          aria-pressed={state.block.type === "numberedListItem"}
          onClick={() =>
            blockType(
              state.block.type === "numberedListItem"
                ? "paragraph"
                : "numberedListItem",
            )
          }
        >
          <ActionIcon name="numbers" />
        </button>
        {popover(
          "alignment",
          "Alignment",
          <ActionIcon name="align" />,
          (["left", "center", "right", "justify"] as const).map((alignment) => (
            <button
              key={alignment}
              aria-pressed={
                "textAlignment" in state.block.props &&
                state.block.props.textAlignment === alignment
              }
              onClick={() => {
                const selected = blocks();
                editor.focus();
                for (const block of selected)
                  if ("textAlignment" in block.props)
                    editor.updateBlock(block, {
                      props: { textAlignment: alignment },
                    });
              }}
            >
              {alignment.charAt(0).toUpperCase() + alignment.slice(1)}
            </button>
          )),
        )}
      </div>
    </div>
  );
}
function ImageEmbed({ blockId }: FilePanelProps) {
  const editor = useBlockNoteEditor<typeof schema.blockSchema>();
  const [url, setURL] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  return (
    <form
      className="image-embed"
      onSubmit={async (event) => {
        event.preventDefault();
        if (busy) return;
        setBusy(true);
        setError("");
        try {
          const path = await importImage(url);
          if (editor.getBlock(blockId))
            editor.updateBlock(blockId, { props: { url: path } });
        } catch (e) {
          setError(
            e instanceof Error ? e.message : "Image could not be embedded",
          );
        } finally {
          setBusy(false);
        }
      }}
    >
      <input
        aria-label="Image URL"
        placeholder="https://…"
        type="url"
        required
        value={url}
        disabled={busy}
        onChange={(e) => setURL(e.target.value)}
      />
      <button className="primary" disabled={busy} type="submit">
        {busy ? "Adding image…" : "Embed image"}
      </button>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
function ImagePanel({ blockId }: FilePanelProps) {
  const Components = useComponentsContext()!;
  const [tab, setTab] = useState("Upload"),
    [loading, setLoading] = useState(false);
  return (
    <Components.FilePanel.Root
      className="bn-panel"
      defaultOpenTab="Upload"
      openTab={tab}
      setOpenTab={setTab}
      loading={loading}
      tabs={[
        {
          name: "Upload",
          tabPanel: <UploadTab blockId={blockId} setLoading={setLoading} />,
        },
        { name: "Embed", tabPanel: <ImageEmbed blockId={blockId} /> },
      ]}
    />
  );
}
export default function Editor({
  document,
  onChange,
  readOnly = false,
  onError,
}: {
  document: Block[];
  onChange: (document: Block[]) => void;
  readOnly?: boolean;
  onError: (message: string) => void;
}) {
  const callback = useRef(onChange);
  const lastDocument = useRef(document);
  callback.current = onChange;
  const editor = useCreateBlockNote({
    schema,
    initialContent: document.length
      ? (document as PartialBlock<typeof schema.blockSchema>[])
      : undefined,
    uploadFile: async (file) => {
      try {
        return await putImage(file);
      } catch (e) {
        onError(String(e));
        throw e;
      }
    },
    resolveFileUrl: imageURL,
  });
  useEffect(
    () =>
      editor.onChange(() => {
        const blocks = editor.document as Block[];
        lastDocument.current = blocks;
        callback.current(blocks);
      }),
    [editor],
  );
  useEffect(() => {
    if (document === lastDocument.current) return;
    lastDocument.current = document;
    if (sameDocument(document, editor.document)) return;
    editor.replaceBlocks(
      editor.document,
      document.length
        ? (document as PartialBlock<
            typeof schema.blockSchema,
            typeof schema.inlineContentSchema,
            typeof schema.styleSchema
          >[])
        : [{ type: "paragraph" }],
    );
  }, [document, editor]);
  async function paste(event: React.ClipboardEvent) {
    const html = event.clipboardData.getData("text/html");
    if (!html.includes("<img")) return;
    event.preventDefault();
    event.stopPropagation();
    const clipboardImages = [...event.clipboardData.files].filter((file) =>
      file.type.startsWith("image/"),
    );
    try {
      const parsed = new DOMParser().parseFromString(html, "text/html");
      for (const unsafe of parsed.querySelectorAll(
        "script,style,iframe,object,embed",
      ))
        unsafe.remove();
      for (const element of parsed.querySelectorAll("*"))
        for (const attr of [...element.attributes])
          if (
            attr.name.startsWith("on") ||
            ["srcdoc", "style"].includes(attr.name)
          )
            element.removeAttribute(attr.name);
      for (const image of parsed.querySelectorAll("img")) {
        const path = image.getAttribute("src") || "";
        try {
          const url = new URL(path, location.origin);
          if (
            url.origin === location.origin &&
            /^\/api\/images\/[a-f0-9-]{36}$/.test(url.pathname)
          ) {
            await imageURL(url.pathname);
            image.setAttribute("src", url.pathname);
            continue;
          }
          const clipboardImage = clipboardImages.shift();
          if (clipboardImage) {
            image.setAttribute("src", await putImage(clipboardImage));
            continue;
          }
          if (
            !/^https?:\/\//i.test(path) &&
            !(
              /^data:image\/(png|jpeg|webp|gif|avif);base64,/i.test(path) &&
              path.length < 14000000
            ) &&
            !path.startsWith(`blob:${location.origin}/`)
          )
            throw new Error("Image unavailable");
          if (/^https?:\/\//i.test(path)) {
            image.setAttribute("src", await importImage(path));
          } else {
            const response = await fetch(path, {
              signal: AbortSignal.timeout(10000),
            });
            if (!response.ok) throw new Error("Image unavailable");
            image.setAttribute("src", await putImage(await response.blob()));
          }
        } catch {
          const placeholder = parsed.createElement("p");
          placeholder.textContent = `[Image could not be copied${image.alt ? `: ${image.alt}` : ""}. Use /image to upload the original image.]`;
          image.replaceWith(placeholder);
        }
      }
      const blocks = editor.tryParseHTMLToBlocks(parsed.body.innerHTML);
      // DOMParser resolves image.src to an absolute URL; persist portable attachment paths.
      function normalizeImages(items: Block[]) {
        for (const block of items) {
          if (block.type === "image" && typeof block.props?.url === "string") {
            const url = new URL(block.props.url, location.origin);
            if (
              url.origin === location.origin &&
              /^\/api\/images\/[a-f0-9-]{36}$/.test(url.pathname)
            )
              block.props.url = url.pathname;
          }
          if (block.children) normalizeImages(block.children);
        }
      }
      normalizeImages(blocks as Block[]);
      editor.insertBlocks(
        blocks,
        editor.getTextCursorPosition().block,
        "after",
      );
    } catch (e) {
      onError(
        e instanceof Error
          ? e.message
          : "Paste failed. Try pasting the text and uploading images separately.",
      );
    }
  }
  return (
    <div
      className="note-editor-surface"
      onPasteCapture={readOnly ? undefined : paste}
    >
      <BlockNoteView
        editor={editor}
        editable={!readOnly}
        theme="light"
        renderEditor={false}
        formattingToolbar={false}
        slashMenu={false}
        filePanel={false}
        sideMenu={false}
      >
        <BlockNoteViewEditor>
          <FilePanelController filePanel={ImagePanel} />
          <SuggestionMenuController
            triggerCharacter="/"
            getItems={async (query) =>
              filterSuggestionItems(
                [
                  ...getDefaultReactSlashMenuItems(editor),
                  {
                    title: "Mermaid diagram",
                    subtext: "Diagram from editable text",
                    group: "Media",
                    aliases: ["diagram", "mermaid"],
                    onItemClick: () =>
                      editor.insertBlocks(
                        [{ type: "mermaid" }],
                        editor.getTextCursorPosition().block,
                        "after",
                      ),
                  },
                ],
                query,
              )
            }
          />
        </BlockNoteViewEditor>
        {!readOnly && <EditorTools />}
      </BlockNoteView>
    </div>
  );
}
