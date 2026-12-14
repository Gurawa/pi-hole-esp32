import React, { useEffect, useRef, useState } from 'react';
import { CornerDownLeft, Terminal, Trash2 } from 'lucide-react';
import { api } from '../api';
import type { CliResult, SummaryStats } from '../engine/types';

interface SerialCliViewProps {
  onStateChanged: (summary: SummaryStats) => void;
  onRefreshAll: () => Promise<void>;
}

const PRESET_COMMANDS = [
  'pihole status',
  'pihole -q doubleclick.net',
  'pihole -d',
  'pihole -v',
  'pihole api stats/summary',
  'pihole allow --list',
  'pihole disable 5m',
  'pihole enable',
  'pihole -g',
  'pihole help',
];

export const SerialCliView: React.FC<SerialCliViewProps> = ({
  onStateChanged,
  onRefreshAll,
}) => {
  const [input, setInput] = useState('');
  const [running, setRunning] = useState(false);
  const [cmdHistory, setCmdHistory] = useState<string[]>([]);
  const [historyIdx, setHistoryIdx] = useState(-1);
  const [transcript, setTranscript] = useState<CliResult[]>([
    {
      command: 'boot',
      exitCode: 0,
      lines: [
        { level: 'accent', text: 'ESP32-Hole UART0 Console (115200 8N1) — Port of Pi-hole CLI' },
        { level: 'info', text: 'Type a pihole command below or click a preset. Changes sync live with the Admin Dashboard.' },
      ],
    },
  ]);

  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [transcript]);

  const execute = async (rawCmd: string) => {
    const cmd = rawCmd.trim();
    if (!cmd || running) return;
    setRunning(true);
    setCmdHistory((prev) => [cmd, ...prev.slice(0, 29)]);
    setHistoryIdx(-1);
    setInput('');
    try {
      const res = await api.runCli(cmd);
      setTranscript((prev) => [...prev, res.result]);
      onStateChanged(res.summary);
      await onRefreshAll();
    } catch (err) {
      setTranscript((prev) => [
        ...prev,
        {
          command: cmd,
          exitCode: 1,
          lines: [{ level: 'err', text: err instanceof Error ? err.message : 'Command failed' }],
        },
      ]);
    } finally {
      setRunning(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowUp' && cmdHistory.length > 0) {
      e.preventDefault();
      const nextIdx = Math.min(cmdHistory.length - 1, historyIdx + 1);
      setHistoryIdx(nextIdx);
      setInput(cmdHistory[nextIdx]);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (historyIdx <= 0) {
        setHistoryIdx(-1);
        setInput('');
      } else {
        const nextIdx = historyIdx - 1;
        setHistoryIdx(nextIdx);
        setInput(cmdHistory[nextIdx]);
      }
    }
  };

  return (
    <div className="space-y-4">
      <section className="bg-white dark:bg-slate-900 border border-[#d2d6de] dark:border-slate-700 rounded-md p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              UART Serial `pihole` Command Console
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Mirrors <span className="font-mono">/firmware/src/cli_repl.cpp</span> and Pi-hole Core CLI subcommands directly against the live engine.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setTranscript([])}
            className="px-2.5 py-1.5 text-xs text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded inline-flex items-center gap-1 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            Clear Console
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5 mb-3">
          {PRESET_COMMANDS.map((cmd) => (
            <button
              key={cmd}
              type="button"
              onClick={() => execute(cmd)}
              disabled={running}
              className="px-2.5 py-1 text-[11px] font-mono text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded border border-slate-200 dark:border-slate-700 cursor-pointer"
            >
              {cmd}
            </button>
          ))}
        </div>

        <div
          ref={scrollRef}
          className="bg-[#111827] text-slate-200 rounded-t-md p-4 font-mono text-xs h-[420px] overflow-y-auto space-y-3"
        >
          {transcript.map((entry, idx) => (
            <div key={idx} className="space-y-0.5">
              {entry.command !== 'boot' && (
                <div className="text-sky-400">
                  <span className="text-emerald-400">esp32-hole&gt;</span> {entry.command}
                </div>
              )}
              {entry.lines.map((line, lIdx) => (
                <div
                  key={lIdx}
                  className={`whitespace-pre-wrap break-words ${
                    line.level === 'ok'
                      ? 'text-emerald-400'
                      : line.level === 'err'
                        ? 'text-red-400'
                        : line.level === 'accent'
                          ? 'text-amber-300 font-semibold'
                          : line.level === 'info'
                            ? 'text-sky-300'
                            : 'text-slate-300'
                  }`}
                >
                  {line.text}
                </div>
              ))}
            </div>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            execute(input);
          }}
          className="flex items-center gap-2 bg-[#1a2226] border-t border-slate-700 rounded-b-md px-3 py-2.5"
        >
          <Terminal className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
          <input
            type="text"
            aria-label="Enter pihole CLI command"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="pihole status | pihole -q doubleclick.net | pihole deny ads.example.com"
            className="flex-1 bg-transparent text-xs font-mono text-slate-100 placeholder:text-slate-500 focus:outline-none"
            disabled={running}
          />
          <button
            type="submit"
            disabled={running || !input.trim()}
            className="px-3 py-1.5 text-xs font-semibold text-white bg-[#96060c] hover:bg-[#7d050a] disabled:opacity-50 rounded inline-flex items-center gap-1 cursor-pointer"
          >
            <CornerDownLeft className="w-3.5 h-3.5" aria-hidden="true" />
            Run
          </button>
        </form>
      </section>
    </div>
  );
};
