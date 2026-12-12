import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { GoogleGenAI } from '@google/genai';
import { getSettings, insertStandup } from './db.js';
import type { StandupReport } from '@g1/shared';

const execFileAsync = promisify(execFile);

export function isGeminiStandupConfigured(): boolean {
  const settings = getSettings();
  if (settings.geminiProviderMode === 'vertex') {
    return Boolean(process.env.GCP_PROJECT_ID);
  }
  return Boolean(process.env.GEMINI_API_KEY);
}

export async function generateGitStandup(params: {
  memberId: string;
  repoPath: string;
  sinceHours: number;
  authorFilter?: string;
  includeDiagram?: boolean;
}): Promise<StandupReport> {
  const { memberId, repoPath, sinceHours, authorFilter, includeDiagram } = params;

  const branchOut = await execFileAsync('git', ['-C', repoPath, 'rev-parse', '--abbrev-ref', 'HEAD']);
  const branch = branchOut.stdout.trim();

  const logArgs = [
    '-C',
    repoPath,
    'log',
    `--since=${sinceHours} hours ago`,
    '--pretty=format:%h | %an | %ai | %s',
    '--shortstat'
  ];
  if (authorFilter?.trim()) {
    logArgs.push(`--author=${authorFilter.trim()}`);
  }

  const logOut = await execFileAsync('git', logArgs, { maxBuffer: 2 * 1024 * 1024 });
  const rawGitLog = logOut.stdout.trim();
  const commitLines = rawGitLog.split('\n').filter((line) => /^[0-9a-f]{7,}\s+\|/.test(line));

  const settings = getSettings();
  const providerMode = settings.geminiProviderMode;
  const modelName = process.env.GEMINI_MODEL || 'gemini-2.5-pro';

  const ai =
    providerMode === 'vertex'
      ? new GoogleGenAI({
          vertexai: true,
          project: process.env.GCP_PROJECT_ID!,
          location: process.env.GCP_LOCATION || 'europe-west1'
        })
      : new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY! });

  const prompt = [
    'You are an engineering lead assistant producing a crisp daily standup report from git commit history.',
    `Repository: ${repoPath} (branch: ${branch}, window: last ${sinceHours}h)`,
    'Output clean Markdown with sections:',
    '1. Completed Since Last Standup (grouped logically by subsystem, citing short commit hashes)',
    '2. Impact & Diff Metrics Summary',
    '3. Suggested Focus & Potential Risks for Today',
    includeDiagram
      ? 'After the Markdown, include a fenced ```svg ... ``` block containing a compact dark-theme 720x220 SVG commit/module flow card suitable for screen-sharing in standup.'
      : '',
    '',
    'Git History:',
    rawGitLog || '(No commits found in this time window — summarize repository status and note 0 commits.)'
  ].join('\n');

  const response = await ai.models.generateContent({
    model: modelName,
    contents: prompt
  });

  const fullText = response.text || '';
  let svgDiagram: string | null = null;
  let cleanMarkdown = fullText;

  const svgMatch = fullText.match(/```svg\s*([\s\S]*?)```/i);
  if (svgMatch) {
    svgDiagram = svgMatch[1].trim();
    cleanMarkdown = fullText.replace(svgMatch[0], '').trim();
  }

  const promptTokens = response.usageMetadata?.promptTokenCount || 0;
  const outputTokens = response.usageMetadata?.candidatesTokenCount || 0;
  // Approximate Gemini Pro pricing ($1.25 / 1M input, $10.00 / 1M output)
  const estimatedCostUsd = Number(((promptTokens * 1.25 + outputTokens * 10.0) / 1_000_000).toFixed(5));

  return insertStandup({
    memberId,
    repoPath,
    branch,
    sinceHours,
    commitCount: commitLines.length,
    markdown: cleanMarkdown,
    svgDiagram,
    modelUsed: modelName,
    providerMode,
    promptTokens,
    outputTokens,
    estimatedCostUsd
  });
}
