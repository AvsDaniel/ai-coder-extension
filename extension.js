const vscode = require('vscode');
const https = require('https');

let chatPanel = null;
let chatHistory = [];

async function getApiKey(context) {
  const savedKey = await context.secrets.get('geminiApiKey');
  if (savedKey) return savedKey;
  const legacyKey = context.globalState.get('geminiApiKey');
  if (!legacyKey) return '';
  await saveApiKey(context, legacyKey);
  return legacyKey;
}

async function saveApiKey(context, key) {
  await context.secrets.store('geminiApiKey', key);
  await context.globalState.update('geminiApiKey', undefined);
}

async function callGemini(apiKey, messages) {
  return new Promise((resolve, reject) => {
    const contents = messages.map(m => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }]
    }));

    const body = JSON.stringify({ contents });

    const options = {
      hostname: 'generativelanguage.googleapis.com',
      path: '/v1beta/models/gemini-3.5-flash-lite:generateContent',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
        'Content-Length': Buffer.byteLength(body)
      }
    };

    const req = https.request(options, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try {
          const json = JSON.parse(data);
          if (json.error) return reject(new Error(json.error.message));
          const text = json.candidates?.[0]?.content?.parts?.[0]?.text;
          resolve(text || 'No response from Gemini.');
        } catch (e) {
          reject(new Error('Failed to parse Gemini response.'));
        }
      });
    });

    req.on('error', reject);
    req.setTimeout(60_000, () => req.destroy(new Error('Gemini request timed out.')));
    req.write(body);
    req.end();
  });
}

function getWebviewContent(hasKey) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>AI Coder</title>
<style>
  @import url('https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;600&family=DM+Sans:wght@400;500;600&display=swap');

  * { box-sizing: border-box; margin: 0; padding: 0; }

  body {
    font-family: 'DM Sans', sans-serif;
    background: var(--vscode-editor-background);
    color: var(--vscode-editor-foreground);
    height: 100vh;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  #setup {
    display: ${hasKey ? 'none' : 'flex'};
    flex-direction: column;
    align-items: center;
    justify-content: center;
    flex: 1;
    gap: 16px;
    padding: 24px;
    text-align: center;
  }

  #setup h2 { font-size: 18px; font-weight: 600; }
  #setup p { font-size: 13px; opacity: 0.7; line-height: 1.6; }

  #setup input {
    width: 100%;
    padding: 10px 14px;
    border-radius: 8px;
    border: 1px solid var(--vscode-input-border);
    background: var(--vscode-input-background);
    color: var(--vscode-input-foreground);
    font-family: 'JetBrains Mono', monospace;
    font-size: 12px;
    outline: none;
  }

  #setup input:focus { border-color: var(--vscode-focusBorder); }

  #setup a {
    color: var(--vscode-textLink-foreground);
    font-size: 13px;
    text-decoration: none;
  }

  #setup a:hover { text-decoration: underline; }

  #chat-container {
    display: ${hasKey ? 'flex' : 'none'};
    flex-direction: column;
    flex: 1;
    overflow: hidden;
  }

  #header {
    padding: 10px 14px;
    border-bottom: 1px solid var(--vscode-panel-border);
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 12px;
    opacity: 0.6;
  }

  #header span { font-weight: 600; font-size: 13px; opacity: 1; }

  #clear-btn {
    background: none;
    border: none;
    color: var(--vscode-editor-foreground);
    cursor: pointer;
    font-size: 11px;
    opacity: 0.5;
    padding: 2px 6px;
    border-radius: 4px;
  }

  #clear-btn:hover { opacity: 1; background: var(--vscode-toolbar-hoverBackground); }

  #messages {
    flex: 1;
    overflow-y: auto;
    padding: 16px 14px;
    display: flex;
    flex-direction: column;
    gap: 14px;
    scroll-behavior: smooth;
  }

  .message {
    display: flex;
    flex-direction: column;
    gap: 4px;
    animation: fadeIn 0.2s ease;
  }

  @keyframes fadeIn { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }

  .message-label {
    font-size: 10px;
    font-weight: 600;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    opacity: 0.45;
  }

  .message-content {
    font-size: 13px;
    line-height: 1.65;
    padding: 10px 12px;
    border-radius: 8px;
    white-space: pre-wrap;
    word-break: break-word;
  }

  .user .message-content {
    background: var(--vscode-button-background);
    color: var(--vscode-button-foreground);
    border-radius: 8px 8px 2px 8px;
    align-self: flex-end;
  }

  .user { align-items: flex-end; }

  .assistant .message-content {
    background: var(--vscode-editor-selectionBackground);
    border-radius: 2px 8px 8px 8px;
  }

  .message-content code {
    font-family: 'JetBrains Mono', monospace;
    font-size: 12px;
    background: var(--vscode-textCodeBlock-background);
    padding: 1px 5px;
    border-radius: 4px;
  }

  .message-content pre {
    background: var(--vscode-textCodeBlock-background);
    padding: 12px;
    border-radius: 8px;
    overflow-x: auto;
    margin: 8px 0;
    font-family: 'JetBrains Mono', monospace;
    font-size: 12px;
    line-height: 1.5;
  }

  .message-content pre code { background: none; padding: 0; }

  #typing {
    display: none;
    padding: 8px 12px;
    font-size: 13px;
    opacity: 0.5;
    font-style: italic;
  }

  #input-area {
    padding: 12px 14px;
    border-top: 1px solid var(--vscode-panel-border);
    display: flex;
    gap: 8px;
    align-items: flex-end;
  }

  #user-input {
    flex: 1;
    padding: 9px 12px;
    border-radius: 8px;
    border: 1px solid var(--vscode-input-border);
    background: var(--vscode-input-background);
    color: var(--vscode-input-foreground);
    font-family: 'DM Sans', sans-serif;
    font-size: 13px;
    resize: none;
    outline: none;
    min-height: 38px;
    max-height: 120px;
    line-height: 1.5;
  }

  #user-input:focus { border-color: var(--vscode-focusBorder); }

  #send-btn {
    padding: 9px 16px;
    border-radius: 8px;
    border: none;
    background: var(--vscode-button-background);
    color: var(--vscode-button-foreground);
    font-family: 'DM Sans', sans-serif;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    white-space: nowrap;
    transition: opacity 0.15s;
  }

  #send-btn:hover { opacity: 0.85; }
  #send-btn:disabled { opacity: 0.4; cursor: not-allowed; }

  #save-key-btn {
    padding: 10px 20px;
    border-radius: 8px;
    border: none;
    background: var(--vscode-button-background);
    color: var(--vscode-button-foreground);
    font-family: 'DM Sans', sans-serif;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    width: 100%;
  }

  #save-key-btn:hover { opacity: 0.85; }

  .welcome {
    text-align: center;
    opacity: 0.45;
    font-size: 13px;
    margin: auto;
    padding: 20px;
    line-height: 1.8;
  }

  .welcome strong { display: block; font-size: 15px; margin-bottom: 8px; opacity: 1; }
</style>
</head>
<body>

<!-- Setup screen -->
<div id="setup">
  <h2>🔑 Enter your Gemini API Key</h2>
  <p>Get a free API key from Google AI Studio.<br>It's completely free — no credit card needed.</p>
  <a href="https://aistudio.google.com/apikey" target="_blank">→ Get free API key at aistudio.google.com</a>
  <input type="password" id="api-key-input" placeholder="Paste your API key here..." />
  <button id="save-key-btn">Save & Start Coding</button>
</div>

<!-- Chat screen -->
<div id="chat-container">
  <div id="header">
    <span>AI Coder</span>
    <button id="clear-btn">Clear chat</button>
  </div>

  <div id="messages">
    <div class="welcome">
      <strong>Gemini AI is ready ✦</strong>
      Ask anything about your code.<br>
      Right-click selected code for quick actions.<br>
      <kbd>Ctrl+Shift+A</kbd> to open anytime.
    </div>
  </div>

  <div id="typing">Gemini is thinking...</div>

  <div id="input-area">
    <textarea id="user-input" placeholder="Ask about your code..." rows="1"></textarea>
    <button id="send-btn">Send</button>
  </div>
</div>

<script>
  const vscode = acquireVsCodeApi();
  const messagesEl = document.getElementById('messages');
  const inputEl = document.getElementById('user-input');
  const sendBtn = document.getElementById('send-btn');
  const typingEl = document.getElementById('typing');
  const clearBtn = document.getElementById('clear-btn');
  const setupEl = document.getElementById('setup');
  const chatEl = document.getElementById('chat-container');
  const saveKeyBtn = document.getElementById('save-key-btn');
  const apiKeyInput = document.getElementById('api-key-input');

  saveKeyBtn.addEventListener('click', () => {
    const key = apiKeyInput.value.trim();
    if (!key) return;
    vscode.postMessage({ type: 'saveKey', key });
    setupEl.style.display = 'none';
    chatEl.style.display = 'flex';
  });

  function renderMessage(role, content) {
    const welcome = messagesEl.querySelector('.welcome');
    if (welcome) welcome.remove();

    const div = document.createElement('div');
    div.className = 'message ' + role;

    const label = document.createElement('div');
    label.className = 'message-label';
    label.textContent = role === 'user' ? 'You' : 'Gemini';

    const contentDiv = document.createElement('div');
    contentDiv.className = 'message-content';
    contentDiv.innerHTML = formatMessage(content);

    div.appendChild(label);
    div.appendChild(contentDiv);
    messagesEl.appendChild(div);
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  function formatMessage(text) {
    return text
      .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
      .replace(/\`\`\`([\\s\\S]*?)\`\`\`/g, '<pre><code>$1</code></pre>')
      .replace(/\`([^\`]+)\`/g, '<code>$1</code>');
  }

  async function sendMessage(text) {
    if (!text.trim()) return;
    renderMessage('user', text);
    inputEl.value = '';
    inputEl.style.height = 'auto';
    sendBtn.disabled = true;
    typingEl.style.display = 'block';
    messagesEl.scrollTop = messagesEl.scrollHeight;
    vscode.postMessage({ type: 'chat', text });
  }

  sendBtn.addEventListener('click', () => sendMessage(inputEl.value));

  inputEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage(inputEl.value);
    }
  });

  inputEl.addEventListener('input', () => {
    inputEl.style.height = 'auto';
    inputEl.style.height = Math.min(inputEl.scrollHeight, 120) + 'px';
  });

  clearBtn.addEventListener('click', () => {
    vscode.postMessage({ type: 'clear' });
    messagesEl.innerHTML = '<div class="welcome"><strong>Chat cleared ✦</strong>Start a new conversation.</div>';
  });

  window.addEventListener('message', (event) => {
    const msg = event.data;
    if (msg.type === 'response') {
      typingEl.style.display = 'none';
      sendBtn.disabled = false;
      renderMessage('assistant', msg.text);
    } else if (msg.type === 'error') {
      typingEl.style.display = 'none';
      sendBtn.disabled = false;
      renderMessage('assistant', '⚠️ Error: ' + msg.text);
    } else if (msg.type === 'inject') {
      inputEl.value = msg.text;
      inputEl.style.height = 'auto';
      inputEl.style.height = Math.min(inputEl.scrollHeight, 120) + 'px';
      inputEl.focus();
    }
  });
</script>
</body>
</html>`;
}

function activate(context) {
  // Register webview view provider
  const provider = {
    async resolveWebviewView(webviewView) {
      chatPanel = webviewView;
      webviewView.webview.options = { enableScripts: true };
      webviewView.webview.onDidReceiveMessage(async (msg) => {
        if (msg.type === 'saveKey') {
          await saveApiKey(context, msg.key);
          chatHistory = [];
        }

        if (msg.type === 'clear') {
          chatHistory = [];
        }

        if (msg.type === 'chat') {
          const apiKey = await getApiKey(context);
          if (!apiKey) {
            webviewView.webview.postMessage({ type: 'error', text: 'No API key set. Please set your Gemini API key.' });
            return;
          }

          // Get current file context
          const editor = vscode.window.activeTextEditor;
          let contextText = '';
          if (editor) {
            const doc = editor.document;
            const selection = editor.selection;
            const selectedText = doc.getText(selection);
            if (selectedText) {
              contextText = `\n\n[Selected code from ${doc.fileName.split(/[\\/]/).pop()}]:\n\`\`\`\n${selectedText}\n\`\`\``;
            } else {
              const fullText = doc.getText();
              const truncated = fullText.length > 3000 ? fullText.substring(0, 3000) + '\n...(truncated)' : fullText;
              contextText = `\n\n[Current file: ${doc.fileName.split(/[\\/]/).pop()}]:\n\`\`\`\n${truncated}\n\`\`\``;
            }
          }

          const userMessage = msg.text + contextText;
          chatHistory.push({ role: 'user', content: userMessage });

          try {
            const response = await callGemini(apiKey, chatHistory);
            chatHistory.push({ role: 'assistant', content: response });
            webviewView.webview.postMessage({ type: 'response', text: response });
          } catch (err) {
            chatHistory.pop();
            webviewView.webview.postMessage({ type: 'error', text: err.message });
          }
        }
      });
      webviewView.webview.html = getWebviewContent(Boolean(await getApiKey(context)));
    }
  };

  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider('aiCoder.chatView', provider)
  );

  // Open chat command
  context.subscriptions.push(
    vscode.commands.registerCommand('aiCoder.openChat', () => {
      vscode.commands.executeCommand('aiCoder.chatView.focus');
    })
  );

  // Set API key command
  context.subscriptions.push(
    vscode.commands.registerCommand('aiCoder.setApiKey', async () => {
      const key = await vscode.window.showInputBox({
        prompt: 'Enter your Gemini API key (get one free at aistudio.google.com)',
        password: true,
        placeHolder: 'AIza...'
      });
      if (key) {
        await saveApiKey(context, key.trim());
        chatHistory = [];
        if (chatPanel) chatPanel.webview.html = getWebviewContent(true);
        vscode.window.showInformationMessage('Gemini API key saved.');
      }
    })
  );

  // Explain code command
  context.subscriptions.push(
    vscode.commands.registerCommand('aiCoder.explainCode', async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor) return;
      const selected = editor.document.getText(editor.selection);
      if (!selected) return vscode.window.showWarningMessage('Select some code first.');

      vscode.commands.executeCommand('aiCoder.chatView.focus');
      setTimeout(() => {
        chatPanel?.webview.postMessage({
          type: 'inject',
          text: `Explain this code:\n\`\`\`\n${selected}\n\`\`\``
        });
      }, 300);
    })
  );

  // Fix code command
  context.subscriptions.push(
    vscode.commands.registerCommand('aiCoder.fixCode', async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor) return;
      const selected = editor.document.getText(editor.selection);
      if (!selected) return vscode.window.showWarningMessage('Select some code first.');

      vscode.commands.executeCommand('aiCoder.chatView.focus');
      setTimeout(() => {
        chatPanel?.webview.postMessage({
          type: 'inject',
          text: `Fix any bugs in this code and explain what you changed:\n\`\`\`\n${selected}\n\`\`\``
        });
      }, 300);
    })
  );
}

function deactivate() {}

module.exports = { activate, deactivate };
