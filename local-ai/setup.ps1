# Run once, while start.ps1 is running: gets the models and makes the two versions this PC uses.
$ErrorActionPreference = 'Stop'
$local = Join-Path (Split-Path $PSScriptRoot -Parent) '.local'
$ollama = Join-Path $local 'ollama\ollama.exe'
$env:OLLAMA_HOST = '127.0.0.1:11434'
function Invoke-Ollama { & $ollama @args; if ($LASTEXITCODE) { throw "ollama $($args[0]) failed" } }

Invoke-Ollama pull gemma4:e2b
Invoke-Ollama pull bge-m3

# Writing: text only. Opening the image and sound parts took minutes on a 4 GB card, and they are never used.
$file = Join-Path $local 'Modelfile'
$weights = (& $ollama show --modelfile gemma4:e2b | Select-String '^FROM ' | Select-Object -First 1).Line
@($weights, 'TEMPLATE {{ .Prompt }}', 'RENDERER gemma4', 'PARSER gemma4', 'PARAMETER top_k 64', 'PARAMETER top_p 0.95') | Set-Content $file -Encoding ascii
Invoke-Ollama create gemma4-text -f $file

# Search: on the processor, so the card is left to the writing model and neither has to be loaded again for each question.
$weights = (& $ollama show --modelfile bge-m3 | Select-String '^FROM ' | Select-Object -First 1).Line
@($weights, 'PARAMETER num_gpu 0') | Set-Content $file -Encoding ascii
Invoke-Ollama create bge-m3 -f $file
Remove-Item $file
