# Bundled Koffi runtime

This folder contains the Koffi 3.1.1 JavaScript runtime and the official
`@koromix/koffi-win32-x64` 3.1.1 native module. The native module is stored at
`build/koffi/win32_x64/koffi.node`, which is one of the paths Koffi checks when
loading its Windows x64 runtime.

The upstream Koffi install script is intentionally omitted because the
prebuilt native module is already included. The plugin only loads Koffi on
Windows x64 to control its browser window. Other platforms do not need the
native module.

Koffi is distributed under the MIT License. See `LICENSE.txt`.
