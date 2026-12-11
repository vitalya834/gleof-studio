# Установка GleoF Studio в эту папку: свой venv (Python 3.11) и node_modules. Ничего глобального не меняет.
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
if (Get-Command uv -ErrorAction SilentlyContinue) {
  uv venv -p 3.11 .venv
  uv pip install --python .venv\Scripts\python.exe -e ".[dev]"
} else {
  py -3.11 -m venv .venv
  .venv\Scripts\python.exe -m pip install -e ".[dev]"
}
Push-Location engine; npm install --no-audit --no-fund; Pop-Location
Write-Host "Готово. Проверка: .venv\Scripts\gleof --help ; тесты: .venv\Scripts\python -m pytest tests ; cd engine; npm test"
