import * as fs from 'fs';
import * as path from 'path';

import { commands, window, workspace, ExtensionContext } from 'vscode';
import {
  LanguageClient,
  LanguageClientOptions,
  ServerOptions,
  TransportKind,
} from 'vscode-languageclient/node';

let client: LanguageClient | undefined;

const SCAN_FILE_LIMIT = 200;

/** Serializes stop/start so overlapping restarts cannot leave two servers running. */
let lifecycle: Promise<void> = Promise.resolve();

function restart(context: ExtensionContext, serverModule: string): Promise<void> {
  const run = async (): Promise<void> => {
    await stopClient();
    await startClient(context, serverModule);
  };
  lifecycle = lifecycle.then(run, run);
  return lifecycle;
}

const MISSING_BUNDLE_MESSAGE =
  'SecretForge AI: language server bundle not found. Run `pnpm --filter @secretforge/lsp-server build`, then reload the window.';

/** Commands declared in package.json `contributes.commands`. */
const CONTRIBUTED_COMMANDS = [
  'secretforge.restartServer',
  'secretforge.askAI',
  'secretforge.scanWorkspace',
];

export async function activate(context: ExtensionContext): Promise<void> {
  const serverModule = resolveServerModule(context);
  if (!serverModule) {
    // Still register the contributed commands, so invoking one explains the
    // problem instead of failing with "command not found".
    const explain = (): void => {
      void window.showErrorMessage(MISSING_BUNDLE_MESSAGE);
    };
    explain();
    context.subscriptions.push(
      ...CONTRIBUTED_COMMANDS.map((command) => commands.registerCommand(command, explain))
    );
    return;
  }

  // Commands are registered before the server starts, so a failed start leaves
  // them available (restart can recover) instead of "command not found".
  context.subscriptions.push(
    commands.registerCommand('secretforge.restartServer', async () => {
      await restart(context, serverModule);
      window.showInformationMessage('SecretForge AI: language server restarted.');
    }),

    commands.registerCommand('secretforge.askAI', async () => {
      const question = await window.showInputBox({
        prompt: 'Ask SecretForge AI about secret management',
        placeHolder: 'How should I rotate a leaked Stripe key?',
      });
      if (!question || !client) return;

      await client.sendRequest('workspace/executeCommand', {
        command: 'secretforge.askAI',
        arguments: [question],
      });
    }),

    commands.registerCommand('secretforge.scanWorkspace', async () => {
      // Opening each document makes the server scan it and publish diagnostics.
      const files = await workspace.findFiles(
        '**/*.{js,jsx,ts,tsx,py,java,go,rb,php,env}',
        '**/node_modules/**',
        SCAN_FILE_LIMIT
      );
      await Promise.all(files.map((file) => workspace.openTextDocument(file)));
      const capped = files.length >= SCAN_FILE_LIMIT;
      window.showInformationMessage(
        capped
          ? `SecretForge AI: scanned the first ${files.length} files (the limit); more may exist. See the Problems panel.`
          : `SecretForge AI: scanned ${files.length} file(s). See the Problems panel.`
      );
    }),

    // The server reads its settings once at initialization, so apply changes
    // by restarting it.
    workspace.onDidChangeConfiguration(async (event) => {
      if (!event.affectsConfiguration('secretforge')) return;
      await restart(context, serverModule);
    })
  );

  await restart(context, serverModule);
}

export function deactivate(): Thenable<void> | undefined {
  return stopClient();
}

async function startClient(context: ExtensionContext, serverModule: string): Promise<void> {
  const config = workspace.getConfiguration('secretforge');

  const serverOptions: ServerOptions = {
    run: { module: serverModule, transport: TransportKind.ipc },
    debug: {
      module: serverModule,
      transport: TransportKind.ipc,
      options: { execArgv: ['--nolazy', '--inspect=6009'] },
    },
  };

  const clientOptions: LanguageClientOptions = {
    documentSelector: [
      { scheme: 'file', language: 'javascript' },
      { scheme: 'file', language: 'javascriptreact' },
      { scheme: 'file', language: 'typescript' },
      { scheme: 'file', language: 'typescriptreact' },
      { scheme: 'file', language: 'python' },
      { scheme: 'file', language: 'java' },
      { scheme: 'file', language: 'go' },
      { scheme: 'file', language: 'ruby' },
      { scheme: 'file', language: 'php' },
      { scheme: 'file', language: 'yaml' },
      { scheme: 'file', language: 'json' },
      { scheme: 'file', pattern: '**/.env' },
      { scheme: 'file', pattern: '**/.env.*' },
      // scanWorkspace also opens files such as prod.env.
      { scheme: 'file', pattern: '**/*.env' },
    ],
    synchronize: {
      fileEvents: workspace.createFileSystemWatcher('**/{.env*,*.env}'),
    },
    initializationOptions: {
      apiUrl: config.get<string>('apiUrl') || 'https://secretforge-ai.workers.dev',
      apiKey: config.get<string>('apiKey') || undefined,
      enableDiagnostics: config.get<boolean>('enableDiagnostics', true),
      enableHover: config.get<boolean>('enableHover', true),
      enableAutocomplete: config.get<boolean>('enableAutocomplete', true),
      enableCodeActions: config.get<boolean>('enableCodeActions', true),
    },
  };

  client = new LanguageClient(
    'secretforgeLanguageServer',
    'SecretForge AI Language Server',
    serverOptions,
    clientOptions
  );

  try {
    await client.start();
  } catch (error) {
    client = undefined;
    void window.showErrorMessage(
      `SecretForge AI: the language server failed to start (${error instanceof Error ? error.message : String(error)}).`
    );
  }
}

async function stopClient(): Promise<void> {
  if (!client) return;
  const running = client;
  client = undefined;
  await running.stop();
}

/**
 * Published builds bundle the server under `server/`; a monorepo checkout
 * resolves it from the sibling lsp-server package instead.
 */
function resolveServerModule(context: ExtensionContext): string | undefined {
  const candidates = [
    context.asAbsolutePath(path.join('server', 'server.js')),
    context.asAbsolutePath(path.join('..', 'lsp-server', 'dist', 'server.js')),
  ];
  return candidates.find((candidate) => fs.existsSync(candidate));
}
