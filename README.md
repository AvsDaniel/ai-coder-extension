# AI Coder

AI Coder is a VS Code extension for chatting about code, explaining a selection, and getting suggested fixes from Gemini.

## Run locally

1. Open this folder in VS Code and press **F5** to launch the Extension Development Host.
2. Open **AI Coder** in the sidebar. Set your Gemini API key there or run **AI Coder: Set Gemini API Key** from the Command Palette.
3. Ask a question in the sidebar or select code and use **AI Coder: Explain Selected Code** or **AI Coder: Fix Selected Code**.

Get a key from [Google AI Studio](https://aistudio.google.com/apikey). The extension uses Gemini 3.5 Flash-Lite and stores the key in VS Code SecretStorage.

## Data sent to Gemini

A chat request includes the conversation and the active editor selection, or up to the first 3,000 characters of the active file when there is no selection. Close sensitive files before starting a chat. Suggestions appear in the sidebar for review.

## Package

With Node.js installed, run `npx @vscode/vsce package --allow-missing-repository` from this folder. In VS Code, choose **Extensions → … → Install from VSIX** and select the generated file.
