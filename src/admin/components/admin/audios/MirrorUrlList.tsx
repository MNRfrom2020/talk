import type { ClipboardEvent } from "react";
import { ChevronDown, ChevronUp, X } from "lucide-react";

import { Button } from "@admin/components/ui/button";
import {
  getMirrorRowIssues,
  type MirrorRowIssue,
} from "@admin/lib/mirrorUrls";

interface MirrorUrlListProps {
  value: string[];
  onChange: (next: string[]) => void;
  primaryUrl?: string | null;
  primaryLabel: string;
}

const rowButtonClass =
  "h-8 w-8 border-[#146321] bg-[#0F0F0F] text-[#4AD94C] hover:bg-[#146321]/30 hover:text-[#4AD94C] disabled:opacity-35";

export default function MirrorUrlList({
  value,
  onChange,
  primaryUrl,
  primaryLabel,
}: MirrorUrlListProps) {
  const rows = value ?? [];
  const issues = getMirrorRowIssues(rows, primaryUrl, primaryLabel);

  const updateRow = (index: number, nextValue: string) => {
    const next = [...rows];
    next[index] = nextValue;
    onChange(next);
  };

  const removeRow = (index: number) => {
    onChange(rows.filter((_, rowIndex) => rowIndex !== index));
  };

  const moveRow = (index: number, direction: -1 | 1) => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= rows.length) return;
    const next = [...rows];
    const [moved] = next.splice(index, 1);
    next.splice(targetIndex, 0, moved);
    onChange(next);
  };

  const handlePaste = (
    event: ClipboardEvent<HTMLInputElement>,
    index: number,
  ) => {
    const text = event.clipboardData.getData("text");
    if (!text.includes("\n") && !text.includes("\r")) return;

    const pastedRows = text
      .split(/\r\n|\r|\n/)
      .map((entry) => entry.trim())
      .filter(Boolean);
    event.preventDefault();
    if (pastedRows.length === 0) return;

    const next = [...rows];
    next.splice(index, 1, ...pastedRows);
    onChange(next);
  };

  return (
    <div className="space-y-2">
      <div className="space-y-2 rounded-md border border-[#146321]/70 bg-[#0F0F0F] p-3">
        {rows.map((row, index) => {
          const issue: MirrorRowIssue = issues[index] ?? {
            error: null,
            warning: null,
          };
          const inputId = `mirror-url-${primaryLabel.toLowerCase().replace(/\s+/g, "-")}-${index}`;
          const messageId = issue.error || issue.warning ? `${inputId}-message` : undefined;

          return (
            <div className="rounded-md border border-[#146321]/50 bg-[#171717] p-2">
              {/* Mobile: serial + actions on top row, input on bottom row */}
              <div className="flex w-full items-center justify-between gap-2 sm:hidden">
                <span className="w-6 shrink-0 text-right font-mono text-xs text-[#4AD94C]">
                  #{index + 1}
                </span>
                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className={rowButtonClass}
                    disabled={index === 0}
                    onClick={() => moveRow(index, -1)}
                    aria-label="Move mirror up"
                    title="Move Up"
                  >
                    <ChevronUp className="h-4 w-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className={rowButtonClass}
                    disabled={index === rows.length - 1}
                    onClick={() => moveRow(index, 1)}
                    aria-label="Move mirror down"
                    title="Move Down"
                  >
                    <ChevronDown className="h-4 w-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="h-8 w-8 border-[#146321] bg-[#0F0F0F] text-neutral-400 hover:bg-red-500/15 hover:text-red-300"
                    onClick={() => removeRow(index)}
                    aria-label="Remove mirror"
                    title="Remove"
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              </div>

              {/* Input — full width on mobile, flex-1 on desktop */}
              <div className="space-y-1">
                <input
                  id={inputId}
                  type="url"
                  value={row}
                  onChange={(event) => updateRow(index, event.target.value)}
                  onBlur={(event) => {
                    const trimmed = event.target.value.trim();
                    if (trimmed !== row) updateRow(index, trimmed);
                  }}
                  onPaste={(event) => handlePaste(event, index)}
                  placeholder="https://example.com/file"
                  aria-label={`Mirror URL ${index + 1}`}
                  aria-invalid={issue.error ? true : undefined}
                  aria-describedby={messageId}
                  className={`w-full rounded-md border bg-[#0F0F0F] px-3 py-1.5 text-sm text-white outline-none transition placeholder:text-neutral-500 focus:border-[#4AD94C] focus:ring-1 focus:ring-[#4AD94C] ${
                    issue.error ? "border-red-500/80" : "border-[#146321]"
                  }`}
                />
                {issue.error ? (
                  <p id={messageId} className="text-xs text-red-400">
                    {issue.error}
                  </p>
                ) : issue.warning ? (
                  <p id={messageId} className="text-xs text-amber-400/90">
                    {issue.warning}
                  </p>
                ) : null}
              </div>

              {/* Desktop: single-row horizontal layout */}
              <div className="hidden sm:flex items-start gap-2">
                <span className="w-6 shrink-0 pt-2 text-right font-mono text-xs text-[#4AD94C]">
                  #{index + 1}
                </span>
                <div className="min-w-0 flex-1 space-y-1">
                  <input
                    id={inputId}
                    type="url"
                    value={row}
                    onChange={(event) => updateRow(index, event.target.value)}
                    onBlur={(event) => {
                      const trimmed = event.target.value.trim();
                      if (trimmed !== row) updateRow(index, trimmed);
                    }}
                    onPaste={(event) => handlePaste(event, index)}
                    placeholder="https://example.com/file"
                    aria-label={`Mirror URL ${index + 1}`}
                    aria-invalid={issue.error ? true : undefined}
                    aria-describedby={messageId}
                    className={`w-full rounded-md border bg-[#0F0F0F] px-3 py-1.5 text-sm text-white outline-none transition placeholder:text-neutral-500 focus:border-[#4AD94C] focus:ring-1 focus:ring-[#4AD94C] ${
                      issue.error ? "border-red-500/80" : "border-[#146321]"
                    }`}
                  />
                  {issue.error ? (
                    <p id={messageId} className="text-xs text-red-400">
                      {issue.error}
                    </p>
                  ) : issue.warning ? (
                    <p id={messageId} className="text-xs text-amber-400/90">
                      {issue.warning}
                    </p>
                  ) : null}
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className={rowButtonClass}
                    disabled={index === 0}
                    onClick={() => moveRow(index, -1)}
                    aria-label="Move mirror up"
                    title="Move Up"
                  >
                    <ChevronUp className="h-4 w-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className={rowButtonClass}
                    disabled={index === rows.length - 1}
                    onClick={() => moveRow(index, 1)}
                    aria-label="Move mirror down"
                    title="Move Down"
                  >
                    <ChevronDown className="h-4 w-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="h-8 w-8 border-[#146321] bg-[#0F0F0F] text-neutral-400 hover:bg-red-500/15 hover:text-red-300"
                    onClick={() => removeRow(index)}
                    aria-label="Remove mirror"
                    title="Remove"
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </div>
          );
        })}

        {rows.length === 0 ? (
          <div className="rounded-md border border-dashed border-[#146321]/50 px-3 py-2 text-xs text-neutral-500">
            No mirrors added.
          </div>
        ) : null}
      </div>

      <Button
        type="button"
        variant="outline"
        size="sm"
        className="border-[#146321] bg-[#171717] text-[#4AD94C] hover:bg-[#146321]/30 hover:text-[#4AD94C]"
        onClick={() => onChange([...rows, ""])}
      >
        + Add Mirror
      </Button>
    </div>
  );
}
