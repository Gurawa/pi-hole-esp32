import React, { useEffect, useState } from 'react';
import { Check, Copy, Download, FileCode2 } from 'lucide-react';
import { api } from '../api';
import type { BoardId, FirmwareFileEntry } from '../engine/types';

interface FirmwareStudioViewProps {
  boardId: BoardId;
  onNotify: (msg: string) => void;
}

const ENV_BY_BOARD: Record<BoardId, { env: string; offset: string }> = {
  'esp32-s3-n16r8': { env: 'esp32-s3-psram-16mb', offset: '0x420000' },
  'esp32-wroom-32': { env: 'esp32-wroom-4mb', offset: '0x150000' },
  'wt32-eth01': { env: 'wt32-eth01', offset: '0x150000' },
};

export const FirmwareStudioView: React.FC<FirmwareStudioViewProps> = ({ boardId, onNotify }) => {
  const [files, setFiles] = useState<FirmwareFileEntry[]>([]);
  const [activePath, setActivePath] = useState<string>('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    api.getFirmwareFiles().then((res) => {
      setFiles(res.files);
      if (res.files.length > 0 && !activePath) {
        setActivePath(res.files[0].path);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boardId]);

  const activeFile = files.find((f) => f.path === activePath) ?? files[0];
  const flashInfo = ENV_BY_BOARD[boardId];

  const handleCopy = async () => {
    if (!activeFile) return;
    await navigator.clipboard.writeText(activeFile.content);
    setCopied(true);
    onNotify(`Copied ${activeFile.path} to clipboard`);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="space-y-5">
      {/* Build & Flash Quick Reference */}
      <section className="bg-white dark:bg-slate-900 border border-[#d2d6de] dark:border-slate-700 rounded-md p-4">
        <div className="flex flex-wrap items-start justify-between gap-4 pb-3 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              PlatformIO C++17 Firmware &amp; Flash Instructions
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              All ESP32 firmware modules live under <span className="font-mono">/firmware/</span> alongside the original Pi-hole Core scripts.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <a
              href="/api/firmware/config.h"
              download="esp32_hole_user_config.h"
              className="px-3.5 py-2 text-xs font-semibold text-white bg-[#96060c] hover:bg-[#7d050a] rounded inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              Download Config Header (.h)
            </a>
            <a
              href="/api/gravity/export.bin"
              download="gravity.phg1.bin"
              className="px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded border border-slate-200 dark:border-slate-700 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              Download gravity.phg1.bin
            </a>
          </div>
        </div>

        <div className="mt-3 bg-[#111827] text-slate-200 rounded p-3 font-mono text-xs overflow-x-auto space-y-1">
          <div className="text-slate-400"># 1. Build &amp; flash ESP32-Hole firmware for {flashInfo.env}</div>
          <div className="text-emerald-400">cd firmware &amp;&amp; pio run -e {flashInfo.env} -t upload</div>
          <div className="text-slate-400 pt-1"># 2. Flash compiled PHG1 binary directly into the gravity partition ({flashInfo.offset})</div>
          <div className="text-sky-300">esptool.py write_flash {flashInfo.offset} gravity.phg1.bin</div>
        </div>
      </section>

      {/* Firmware Source File Browser */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-[#d2d6de] dark:border-slate-700 rounded-md overflow-hidden">
          <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-300">
            Firmware Project Files ({files.length})
          </div>
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {files.map((file) => {
              const isSelected = activeFile?.path === file.path;
              return (
                <li key={file.path}>
                  <button
                    type="button"
                    onClick={() => setActivePath(file.path)}
                    className={`w-full text-left px-3.5 py-2.5 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-red-50/80 dark:bg-red-950/30 text-[#96060c] dark:text-red-300'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <div className="flex items-center gap-2 font-mono text-xs font-medium">
                      <FileCode2 className="w-3.5 h-3.5 shrink-0 opacity-70" aria-hidden="true" />
                      <span className="truncate">{file.path}</span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 line-clamp-2">
                      {file.description}
                    </p>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>

        <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-[#d2d6de] dark:border-slate-700 rounded-md overflow-hidden">
          {activeFile ? (
            <>
              <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {activeFile.path}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {activeFile.description}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleCopy}
                  className="px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded inline-flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-500" aria-hidden="true" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      Copy
                    </>
                  )}
                </button>
              </div>
              <pre className="p-4 bg-[#111827] text-slate-200 font-mono text-xs leading-relaxed overflow-x-auto max-h-[560px] overflow-y-auto">
                <code>{activeFile.content}</code>
              </pre>
            </>
          ) : (
            <p className="p-6 text-xs text-slate-500">Loading firmware files...</p>
          )}
        </div>
      </section>
    </div>
  );
};
