"use client";

// The shared editor: CodeMirror bound to the session's Yjs document, with everyone's cursor and name.
// Loaded only when someone opens a code-along.
import { useEffect, useRef } from "react";
import { basicSetup } from "codemirror";
import { indentWithTab } from "@codemirror/commands";
import { python } from "@codemirror/lang-python";
import { PostgreSQL, SQLite, sql, StandardSQL } from "@codemirror/lang-sql";
import { StreamLanguage, indentUnit } from "@codemirror/language";
import { r } from "@codemirror/legacy-modes/mode/r";
import { Compartment, EditorState, Prec } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { yCollab, yUndoManagerKeymap } from "y-codemirror.next";
import * as Y from "yjs";
import type { PairLang, PairSession, SqlEngine } from "@/lib/pair/session";

function language(lang: PairLang, engine: SqlEngine | null) {
  if (lang === "python") return [python(), indentUnit.of("    ")];
  if (lang === "r") return [StreamLanguage.define(r), indentUnit.of("  ")];
  return [sql({ dialect: engine === "postgres" ? PostgreSQL : engine === "sqlite" ? SQLite : StandardSQL, upperCaseKeywords: true }), indentUnit.of("  ")];
}

const theme = EditorView.theme({
  "&": { height: "100%", fontSize: "14px", backgroundColor: "#fff" },
  ".cm-scroller": { fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace", lineHeight: "1.55" },
  ".cm-content": { padding: "10px 0" },
  ".cm-gutters": { backgroundColor: "#FAF9F6", borderRight: "1px solid #E7E4DC", color: "#8A877F" },
  "&.cm-focused": { outline: "none" },
  ".cm-ySelectionInfo": { fontFamily: "system-ui, sans-serif", fontWeight: "600", fontSize: "11px", padding: "1px 4px", borderRadius: "3px 3px 3px 0", opacity: "1", top: "-1.35em" },
});

export default function PairEditor({
  session,
  lang,
  engine,
  readOnly,
  onRun,
}: {
  session: PairSession;
  lang: PairLang;
  engine: SqlEngine | null;
  readOnly: boolean;
  onRun: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const langSlot = useRef(new Compartment());
  const roSlot = useRef(new Compartment());
  const runRef = useRef(onRun);
  runRef.current = onRun;

  useEffect(() => {
    if (!host.current) return;
    const undo = new Y.UndoManager(session.text);
    const run = () => {
      runRef.current();
      return true;
    };
    const editor = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: session.text.toString(),
        extensions: [
          Prec.highest(keymap.of([{ key: "Mod-Enter", run }, { key: "Shift-Enter", run }])),
          keymap.of([...yUndoManagerKeymap, indentWithTab]),
          basicSetup,
          theme,
          EditorView.lineWrapping,
          EditorView.contentAttributes.of({ "aria-label": "Shared code", "data-testid": "pair-editor" }),
          langSlot.current.of(language(lang, engine)),
          roSlot.current.of([EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)]),
          yCollab(session.text, session.awareness, { undoManager: undo }),
        ],
      }),
    });
    view.current = editor;
    if (!readOnly) editor.focus();
    return () => {
      editor.destroy();
      undo.destroy();
      view.current = null;
    };
    // The editor is made once per session; language and lock changes are applied below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);

  useEffect(() => {
    view.current?.dispatch({ effects: langSlot.current.reconfigure(language(lang, engine)) });
  }, [lang, engine]);

  useEffect(() => {
    view.current?.dispatch({ effects: roSlot.current.reconfigure([EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)]) });
  }, [readOnly]);

  return <div ref={host} className="h-full min-h-0 overflow-hidden" />;
}
