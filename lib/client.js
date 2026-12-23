window.__ModuleLoader__.load({
	id: "dsh-mneko",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		// \0rolldown/runtime.js
		var __create = Object.create;
		var __defProp = Object.defineProperty;
		var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
		var __getOwnPropNames = Object.getOwnPropertyNames;
		var __getProtoOf = Object.getPrototypeOf;
		var __hasOwnProp = Object.prototype.hasOwnProperty;
		var __copyProps = (to, from, except, desc) => {
			if (from && typeof from === "object" || typeof from === "function") for (var keys = __getOwnPropNames(from), i = 0, n = keys.length, key; i < n; i++) {
				key = keys[i];
				if (!__hasOwnProp.call(to, key) && key !== except) __defProp(to, key, {
					get: ((k) => from[k]).bind(null, key),
					enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable
				});
			}
			return to;
		};
		var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(isNodeMode || !mod || !mod.__esModule || !__hasOwnProp.call(mod, "default") ? __defProp(target, "default", {
			value: mod,
			enumerable: true
		}) : target, mod));
		let react = require("react");
		react = __toESM(react, 1);
		let react_jsx_runtime = require("react/jsx-runtime");
		// src/mark.tsx
		const back = "M10 53 C10 40 14 27 19.3 17.2 C21.2 13.7 23.6 12.9 27.6 14 C34.1 15.8 40.1 19 46.6 23.5 C54.9 20.7 62.3 20 69.6 21.2 C75.9 15.5 82.3 11.6 88.3 9.5 C91.5 8.4 94.2 10 95.5 13.2 C98.1 20 99.8 30.9 99.8 38.8 C99.8 40 99.3 40.5 98.3 40.8 C91.8 42.7 85.7 47 80.3 52 C75.5 51.4 70.3 51.7 65.8 52.6 C60.8 48.9 55.6 46.1 50.5 45 C44.6 43.7 39.8 46.3 37.5 51.8 C33.1 62.4 31.9 73.8 35.4 83.9 C35.7 84.9 35.5 85.4 34.6 86 C28 90.3 20.5 93.1 12.4 94.3 C10.2 94.6 9.5 93.2 10.5 91.3 C14.6 83.7 15.1 76.8 12.5 68.8 C10.8 63.7 10 58.5 10 53 Z M25.44 39.49 C28.43 38.77 31.7 39.8 34.23 42.67 C35.32 43.95 35.21 45.35 34.49 46.25 C33.76 47.21 32.4 47.47 31.13 46.49 C29.47 45.17 28.01 44.62 26.75 44.92 C25.48 45.23 24.43 46.38 23.55 48.31 C22.86 49.76 21.54 50.15 20.45 49.62 C19.4 49.15 18.66 47.95 19.05 46.31 C20.01 42.61 22.45 40.21 25.44 39.49 Z M60.17 30.33 C63.19 29.63 66.49 30.71 69.02 33.62 C70.11 34.93 69.99 36.34 69.25 37.24 C68.5 38.21 67.13 38.46 65.86 37.46 C64.19 36.11 62.72 35.54 61.44 35.84 C60.16 36.13 59.08 37.29 58.18 39.23 C57.47 40.69 56.13 41.07 55.03 40.52 C53.98 40.04 53.24 38.82 53.65 37.17 C54.65 33.44 57.14 31.03 60.17 30.33 Z";
		const front = "M41.8 72.9 C41.8 67.4 43 61.6 45.5 55.7 C46.5 53.3 48.1 52.8 50.6 53.5 C55.2 54.8 60.5 57.9 64.8 61.6 C71.3 60.1 77.2 59.8 83.8 60.7 C89.5 55 95.5 50.7 101 49 C104.1 48 105.9 48.9 107.1 51.8 C111.7 63.3 112.1 75.1 107.3 85.9 C104.4 92.5 104.8 98.9 108.9 106.4 C110 108.4 109.2 109.8 106.8 109.4 C99.3 108.2 92.2 105.6 85.8 101.1 C61.6 105.2 41.8 95.7 41.8 72.9 Z";
		const squint = "M58.51 71.53 C61.25 72.86 64.19 74.14 67.04 75.45 C68.05 75.91 68.67 76.58 68.77 77.49 C68.86 78.4 68.41 79.18 67.52 79.85 C65.02 81.74 62.42 83.62 60.03 85.5 C57.36 87.55 54.25 83.9 56.87 81.73 C58.26 80.62 59.77 79.48 61.07 78.32 C59.55 77.47 57.83 76.68 56.24 75.89 C53.21 74.34 55.47 70.1 58.51 71.53 Z";
		const dot = "M89.58 69.58 C91.23 69.4 92.65 69.96 93.58 71.14 C94.48 72.26 94.91 73.34 95.06 74.77 C95.22 76.21 95.03 77.35 94.4 78.64 C93.74 79.99 92.48 80.84 90.82 81.02 C89.17 81.2 87.75 80.64 86.82 79.46 C85.92 78.34 85.49 77.26 85.34 75.83 C85.18 74.39 85.37 73.25 86 71.96 C86.66 70.61 87.92 69.76 89.58 69.58 Z";
		const wide = "M61.59 72.63 C63.21 72.46 64.59 73 65.5 74.14 C66.37 75.24 66.79 76.29 66.94 77.69 C67.09 79.08 66.91 80.2 66.29 81.45 C65.65 82.77 64.42 83.59 62.81 83.77 C61.19 83.94 59.81 83.4 58.9 82.26 C58.03 81.16 57.61 80.11 57.46 78.71 C57.31 77.32 57.49 76.2 58.11 74.95 C58.75 73.63 59.98 72.81 61.59 72.63 Z";
		const dash = "M89.9 72.51 C91.7 72.32 93.21 72.15 95.16 71.94 C96.72 71.77 98.06 72.88 98.22 74.43 C98.39 75.97 97.32 77.35 95.77 77.52 C93.81 77.73 92.31 77.89 90.5 78.09 C88.7 78.28 87.19 78.45 85.24 78.66 C83.68 78.83 82.34 77.72 82.18 76.17 C82.01 74.63 83.08 73.25 84.63 73.08 C86.59 72.87 88.09 72.71 89.9 72.51 Z";
		const laugh = "M92.43 67.8 C95.16 65.7 98.36 69.45 95.67 71.67 C94.24 72.81 92.7 73.98 91.36 75.17 C92.92 76.05 94.68 76.86 96.32 77.67 C99.43 79.26 97.11 83.61 93.99 82.14 C91.17 80.79 88.16 79.47 85.23 78.12 C84.19 77.65 83.56 76.96 83.46 76.03 C83.36 75.1 83.83 74.3 84.74 73.61 C87.31 71.67 89.97 69.73 92.43 67.8 Z";
		const fullBack = "M10 53 C10 40 14 27 19.3 17.2 C21.2 13.7 23.6 12.9 27.6 14 C34.1 15.8 40.1 19 46.6 23.5 C54.9 20.7 62.3 20 69.6 21.2 C75.9 15.5 82.3 11.6 88.3 9.5 C91.5 8.4 94.2 10 95.5 13.2 C98.1 20 99.8 30.9 99.8 38.8 C99.8 40 99.3 40.5 98.3 40.8 C91.8 42.7 85.7 47 80.3 52 C75.5 51.4 70.3 51.7 65.8 52.6 C60.8 48.9 55.6 46.1 50.5 45 C44.6 43.7 39.8 46.3 37.5 51.8 C33.1 62.4 31.9 73.8 35.4 83.9 C35.7 84.9 35.5 85.4 34.6 86 C28 90.3 20.5 93.1 12.4 94.3 C10.2 94.6 9.5 93.2 10.5 91.3 C14.6 83.7 15.1 76.8 12.5 68.8 C10.8 63.7 10 58.5 10 53 Z M25.48 39.66 C28.35 38.97 31.5 39.96 33.93 42.71 C34.98 43.95 34.87 45.3 34.18 46.16 C33.48 47.09 32.18 47.33 30.96 46.39 C29.36 45.12 27.95 44.59 26.74 44.89 C25.52 45.18 24.51 46.29 23.66 48.14 C23 49.53 21.73 49.91 20.68 49.4 C19.68 48.94 18.96 47.79 19.34 46.22 C20.26 42.66 22.61 40.35 25.48 39.66 Z M60.21 30.5 C63.12 29.83 66.28 30.86 68.72 33.67 C69.77 34.92 69.65 36.28 68.94 37.15 C68.22 38.08 66.91 38.32 65.68 37.36 C64.08 36.06 62.66 35.51 61.43 35.8 C60.2 36.08 59.17 37.2 58.29 39.06 C57.61 40.46 56.33 40.83 55.27 40.3 C54.26 39.84 53.55 38.67 53.94 37.08 C54.9 33.49 57.3 31.18 60.21 30.5 Z";
		const fullFront = "M41 71.9 C41 66.4 42.2 60.6 44.7 54.7 C45.7 52.3 47.3 51.8 49.8 52.5 C54.4 53.8 59.7 56.9 64 60.6 C70.5 59.1 76.4 58.8 83 59.7 C88.7 54 94.7 49.7 100.2 48 C103.3 47 105.1 47.9 106.3 50.8 C110.9 62.3 111.3 74.1 106.5 84.9 C103.6 91.5 104 97.9 108.1 105.4 C109.2 107.4 108.4 108.8 106 108.4 C98.5 107.2 91.4 104.6 85 100.1 C60.8 104.2 41 94.7 41 71.9 Z M57.85 70.79 C60.49 72.06 63.31 73.29 66.06 74.56 C67.03 75 67.62 75.64 67.71 76.51 C67.81 77.39 67.37 78.14 66.51 78.78 C64.11 80.6 61.61 82.41 59.31 84.22 C56.75 86.19 53.75 82.68 56.28 80.6 C57.61 79.53 59.06 78.43 60.31 77.32 C58.85 76.5 57.2 75.74 55.66 74.98 C52.76 73.49 54.93 69.41 57.85 70.79 Z M88.8 68.8 C90.39 68.63 91.76 69.17 92.65 70.3 C93.51 71.38 93.93 72.41 94.08 73.79 C94.23 75.17 94.04 76.27 93.44 77.51 C92.81 78.81 91.59 79.62 90 79.8 C88.41 79.97 87.04 79.43 86.15 78.3 C85.29 77.22 84.87 76.19 84.72 74.81 C84.57 73.43 84.76 72.33 85.36 71.09 C85.99 69.79 87.21 68.98 88.8 68.8 Z";
		function MnekoMark({ size = 18, className }) {
			const small = size <= 24;
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("svg", {
				viewBox: "0 0 120 120",
				width: size,
				height: size,
				"aria-hidden": "true",
				fillRule: "evenodd",
				className: className ? `dsh-mneko-mark ${className}` : "dsh-mneko-mark",
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("g", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", {
					className: "is-back",
					d: small ? back : fullBack
				}), small ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("g", {
					className: "is-front",
					children: [
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", {
							className: "wink",
							d: front + squint + dot
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", {
							className: "bright",
							d: front + wide + dot
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", {
							className: "dash",
							d: front + squint + dash
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", {
							className: "laugh",
							d: front + squint + laugh
						})
					]
				}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", {
					className: "is-front",
					d: fullFront
				})] })
			});
		}
		// src/settings.tsx
		function MnekoSettingsIcon() {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(MnekoMark, { size: 16 });
		}
		function MnekoSettings({ controller, close }) {
			const snap = (0, react.useSyncExternalStore)(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
			const { status, saving, preferenceError } = snap;
			const prefs = status?.preferences;
			const on = prefs?.enabled ?? true;
			const online = Boolean(status?.online);
			const appInstalled = online || Boolean(status?.appInstalled || status?.canAutoStart);
			const currentVer = status?.appVersion || status?.version;
			const installing = Boolean(snap.installing || status?.installingRuntime);
			const waiting = Boolean(saving || snap.starting || installing || snap.checkingUpdate);
			const updateInfo = snap.updateInfo;
			(0, react.useEffect)(() => {
				controller.refresh();
			}, [controller]);
			const row = (key, label, detail) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("label", {
				className: "dsh-mneko-option",
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("strong", { children: label }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("small", { children: detail })] }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
					type: "checkbox",
					role: "switch",
					checked: prefs?.[key] ?? false,
					"aria-label": label,
					"data-testid": "dsh-mneko-pref-" + key,
					disabled: !prefs?.writable || waiting,
					onChange: (ev) => void controller.change(key, ev.target.checked)
				})]
			});
			const enter = (settings) => {
				close?.();
				controller.openPage(settings ? "settings" : "topics");
			};
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
				className: "dsh-mneko-settings",
				"aria-label": "Mneko",
				"data-testid": "dsh-mneko-settings",
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "dsh-mneko-preferences",
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: "dsh-mneko-option dsh-mneko-connection",
							children: [
								/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
									className: "dsh-mneko-identity",
									children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(MnekoMark, { size: 26 }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("strong", { children: "Mneko" })]
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
									role: "status",
									children: [!status ? "正在检测" : !on ? "已关闭" : online ? "已连接" : installing ? "正在安装并启动…" : appInstalled ? "未启动" : "未安装桌面端", currentVer && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
										className: "dsh-mneko-version",
										children: ["v", currentVer.replace(/^v/i, "")]
									})]
								}),
								on && online && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
									type: "button",
									onClick: () => enter(false),
									children: "打开主题"
								}),
								on && appInstalled && updateInfo?.updateAvailable && updateInfo.canAutoInstall && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
									type: "button",
									disabled: waiting,
									onClick: controller.installLocal,
									children: installing ? "更新中…" : `更新至 v${updateInfo.latestVersion}`
								}),
								on && appInstalled && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
									type: "button",
									disabled: waiting,
									onClick: () => void controller.checkUpdate(false),
									children: snap.checkingUpdate ? "检查中…" : snap.updateChecked && updateInfo && !updateInfo.updateAvailable ? "已是最新" : "检查更新"
								}),
								on && !online && status?.canAutoStart && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
									type: "button",
									disabled: waiting,
									onClick: controller.startLocal,
									children: snap.starting ? "启动中…" : "启动 Mneko"
								}),
								on && !online && !status?.canAutoStart && status?.canInstallRuntime && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
									type: "button",
									disabled: waiting,
									onClick: controller.installLocal,
									children: installing ? "正在安装并启动…" : "安装并启动"
								}),
								on && !online && !status?.canAutoStart && !status?.canInstallRuntime && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
									type: "button",
									disabled: waiting,
									onClick: () => void controller.refresh(),
									children: "重新检测"
								})
							]
						}), prefs && row("enabled", "在 DSH 中使用 Mneko", "关闭后移除面板和对话工具。独立应用和已有数据会保留。")]
					}),
					on && prefs && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h3", { children: "会话" }), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "dsh-mneko-preferences",
						children: [row("injectMemory", "为新会话提供主题目录", "每个会话最多一次。关闭后仍可按需查找历史。"), row("autoStart", "自动启动本地服务", "需要时启动 Mneko，已在运行时直接连接。")]
					})] }),
					on && online && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: "dsh-mneko-preferences dsh-mneko-manage",
						children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
							type: "button",
							className: "dsh-mneko-option",
							onClick: () => enter(true),
							"data-testid": "dsh-mneko-manage",
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("strong", { children: "连接与设置" }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("small", { children: "在 Mneko 中管理对话来源、模型和任务策略。" })] }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("svg", {
								"aria-hidden": "true",
								viewBox: "0 0 16 16",
								width: "16",
								height: "16",
								fill: "none",
								children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", {
									d: "m6 3 5 5-5 5",
									stroke: "currentColor",
									strokeWidth: "1.5",
									strokeLinecap: "round",
									strokeLinejoin: "round"
								})
							})]
						})
					}),
					status && (!prefs || !prefs.writable) && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", { children: "当前 DSH 配置为只读。" }),
					(preferenceError || snap.statusError) && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
						role: "alert",
						children: preferenceError || snap.statusError
					})
				]
			});
		}
		// src/protocol.ts
		const MNEKO_PLUGIN_ID = "dsh-mneko";
		const MNEKO_RPC_CHANNEL = "/mneko-rpc";
		const MNEKO_EMBED_PROTOCOL = "mneko:host:v1";
		// src/embed-frame.tsx
		const MnekoEmbedFrame = react.default.forwardRef(function MnekoEmbedFrame({ embedUrl, dark, themeVars, workspace, selection, query, canAutoStart = false, starting = false, installing = false, installActions, statusError, onStartLocal, onRetryDiscover, onFullscreenChange, modelOffer, className, style }, ref) {
			const iframeRef = (0, react.useRef)(null);
			const [ready, setReady] = (0, react.useState)(false);
			const [failed, setFailed] = (0, react.useState)(false);
			const [retry, setRetry] = (0, react.useState)(0);
			const [needsModel, setNeedsModel] = (0, react.useState)(false);
			const targetOrigin = (() => {
				if (!embedUrl) return "*";
				try {
					return new URL(embedUrl).origin;
				} catch {
					return "*";
				}
			})();
			const postToFrame = (type, payload) => {
				const win = iframeRef.current?.contentWindow;
				if (!win) return;
				try {
					win.postMessage({
						protocol: MNEKO_EMBED_PROTOCOL,
						type,
						...payload
					}, targetOrigin);
				} catch {}
			};
			(0, react.useImperativeHandle)(ref, () => ({ setMode(mode) {
				postToFrame("mneko:mode", { mode });
			} }), [targetOrigin]);
			(0, react.useEffect)(() => {
				setReady(false);
				setNeedsModel(false);
				setFailed(false);
			}, [embedUrl, retry]);
			(0, react.useEffect)(() => {
				if (!embedUrl || ready) return;
				const timer = setTimeout(() => setFailed(true), 6500);
				return () => clearTimeout(timer);
			}, [
				embedUrl,
				ready,
				retry
			]);
			(0, react.useEffect)(() => {
				const onMessage = (ev) => {
					if (!iframeRef.current?.contentWindow || ev.source !== iframeRef.current.contentWindow) return;
					if (targetOrigin !== "*" && ev.origin !== targetOrigin) return;
					const data = ev.data;
					if (!data || typeof data !== "object" || data.protocol !== "mneko:host:v1") return;
					if (data.type === "mneko:ready") setReady(true);
					else if (data.type === "mneko:model-setup" && typeof data.needed === "boolean") setNeedsModel(data.needed);
					else if (data.type === "mneko:fullscreen" && typeof data.fullscreen === "boolean") onFullscreenChange?.(data.fullscreen);
				};
				window.addEventListener("message", onMessage);
				return () => window.removeEventListener("message", onMessage);
			}, [targetOrigin, onFullscreenChange]);
			(0, react.useEffect)(() => {
				if (!ready) return;
				postToFrame("mneko:theme", {
					dark,
					...themeVars ? { vars: themeVars } : {}
				});
			}, [
				ready,
				dark,
				themeVars
			]);
			const sentSelection = (0, react.useRef)(void 0);
			(0, react.useEffect)(() => {
				if (!ready) {
					sentSelection.current = void 0;
					return;
				}
				if (!selection) sentSelection.current = void 0;
				else if (sentSelection.current !== selection) {
					sentSelection.current = selection;
					postToFrame("mneko:context", selection);
					return;
				}
				const trimmedQuery = query?.trim();
				if (!trimmedQuery) return;
				postToFrame("mneko:context", {
					query: trimmedQuery,
					...workspace ? { workspace } : {}
				});
			}, [
				ready,
				workspace,
				query,
				selection
			]);
			if (embedUrl && failed && !ready) return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: "dsh-mneko-offline",
				role: "alert",
				"data-testid": "dsh-mneko-frame-error",
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: "dsh-mneko-offline-title",
						children: "无法打开 Mneko"
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: "dsh-mneko-offline-desc",
						children: "请确认已更新并启动 Mneko 桌面版。"
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
						type: "button",
						className: "dsh-mneko-btn-ghost",
						onClick: () => {
							setRetry((n) => n + 1);
							onRetryDiscover?.();
						},
						children: "重新连接"
					})
				]
			});
			if (!embedUrl) {
				const busy = starting || installing;
				return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: `dsh-mneko-offline ${className || ""}`,
					style,
					"data-testid": "dsh-mneko-offline",
					children: [
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: "dsh-mneko-offline-orb",
							"aria-hidden": "true",
							children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(MnekoMark, { size: 56 })
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: "dsh-mneko-offline-title",
							children: "连接本地 Mneko"
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: "dsh-mneko-offline-desc",
							children: installActions ? "尚未安装本机 Mneko 桌面端，点击下方按钮即可自动下载安装并启动。" : "本机 Mneko 桌面端尚未运行，启动后即可在此查看会话主题与进展。"
						}),
						statusError ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: "dsh-mneko-offline-err",
							children: statusError
						}) : null,
						/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							className: "dsh-mneko-offline-actions",
							children: [canAutoStart && onStartLocal ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
								type: "button",
								className: "dsh-mneko-btn-primary",
								disabled: busy,
								onClick: onStartLocal,
								children: starting ? "正在启动…" : "启动 Mneko"
							}) : installActions, onRetryDiscover ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
								type: "button",
								className: "dsh-mneko-btn-ghost",
								disabled: busy,
								onClick: onRetryDiscover,
								children: "重新检测"
							}) : null]
						})
					]
				});
			}
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [needsModel && modelOffer, /* @__PURE__ */ (0, react_jsx_runtime.jsx)("iframe", {
				ref: iframeRef,
				src: embedUrl,
				title: "Mneko",
				allow: "clipboard-read; clipboard-write",
				className: `dsh-mneko-iframe ${className || ""}`,
				style,
				"data-testid": "dsh-mneko-iframe"
			})] });
		});
		// \0dsh-mneko-client-css.mjs
		var _dsh_mneko_client_css_default = "/* dsh-mneko native host styling using DSH design tokens */\n\nbody[data-dsh-mneko-docked=\"true\"] {\n  box-sizing: border-box;\n  padding-right: var(--dsh-mneko-dock-width, 440px);\n  transition: padding-right 220ms cubic-bezier(0.22, 1, 0.36, 1);\n}\n\nbody[data-dsh-mneko-docked=\"true\"][data-dsh-mneko-dragging=\"true\"] {\n  transition: none;\n}\n\n.dsh-mneko-footer-btn {\n  display: inline-flex;\n  align-items: center;\n  gap: 8px;\n  width: 100%;\n  height: 36px;\n  padding: 0 10px;\n  border: 0;\n  border-radius: 10px;\n  background: transparent;\n  color: var(--dsw-alias-label-secondary, #5f6368);\n  font-family: var(--dsw-font-family, -apple-system, BlinkMacSystemFont, \"SF Pro Text\", sans-serif);\n  font-size: 13px;\n  font-weight: 500;\n  cursor: pointer;\n  transition: background-color 140ms ease, color 140ms ease;\n  position: relative;\n  text-align: left;\n}\n\n.dsh-mneko-footer-btn.is-rail {\n  width: 36px;\n  padding: 0;\n  justify-content: center;\n  margin: 0 auto;\n}\n\n.dsh-mneko-footer-btn:hover {\n  background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, 0.05));\n  color: var(--dsw-alias-label-primary, #1f1f1f);\n}\n\n.dsh-mneko-footer-btn.is-open {\n  background: var(--dsw-alias-interactive-bg-hover, rgba(69, 117, 180, 0.1));\n  color: var(--dsw-alias-label-primary, #1f1f1f);\n}\n\n.dsh-mneko-footer-icon {\n  position: relative;\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  width: 20px;\n  height: 20px;\n  flex-shrink: 0;\n}\n\n.dsh-mneko-mark {\n  --ink: #27343d;\n  --peach: #f48655;\n  --face: translate(3.2px, 6px);\n  display: block;\n  flex: none;\n  pointer-events: none;\n}\nbody[data-ds-dark-theme] .dsh-mneko-mark {\n  --ink: #fff8e9;\n  --peach: #ff976a;\n  --face: translate(1px, 3.6px);\n}\n.dsh-mneko-mark > g { transform: var(--face); }\n.dsh-mneko-mark .is-back { fill: var(--ink); }\n.dsh-mneko-mark .is-front { fill: var(--peach); }\n.dsh-mneko-mark .is-front path { display: none; }\n.dsh-mneko-mark .is-front .wink { display: block; }\nbutton:is(.is-open, :hover, :focus-visible, :active) .dsh-mneko-mark .wink { display: none; }\nbutton.is-open:not(:active) .dsh-mneko-mark .laugh,\nbutton:is(:hover, :focus-visible):not(.is-open, :active) .dsh-mneko-mark .bright,\nbutton:active .dsh-mneko-mark .dash { display: block; }\n\n@media (prefers-reduced-motion: no-preference) {\n  button:is(:hover, :focus-visible) .dsh-mneko-mark .is-back,\n  button.is-open .dsh-mneko-mark .is-front {\n    transform-box: fill-box;\n    transform-origin: center;\n    animation: dshMnekoNod 420ms ease-out;\n  }\n  button.is-open .dsh-mneko-mark .is-front { animation-delay: 140ms; }\n  @keyframes dshMnekoNod {\n    40% { transform: translateY(-5px) rotate(5deg); }\n  }\n}\n\n.dsh-mneko-footer-label {\n  flex: 1 1 auto;\n  min-width: 0;\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}\n\n.dsh-mneko-status-dot {\n  width: 6.5px;\n  height: 6.5px;\n  border-radius: 9999px;\n  background: var(--dsw-alias-label-tertiary, #9aa0a6);\n  flex-shrink: 0;\n  transition: background-color 180ms ease, box-shadow 180ms ease;\n}\n\n.dsh-mneko-status-dot.is-online {\n  background: var(--dsw-alias-state-success-primary, #34a853);\n  box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsw-alias-state-success-primary, #34a853) 24%, transparent);\n}\n\n.dsh-mneko-rail-dot {\n  position: absolute;\n  top: -1px;\n  right: -2px;\n  width: 6px;\n  height: 6px;\n  border-radius: 9999px;\n  background: var(--dsw-alias-state-success-primary, #34a853);\n  border: 1.5px solid var(--dsw-specific-sidebar-fill, var(--dsw-alias-bg-base, #fff));\n}\n\n.dsh-mneko-header-btn {\n  position: relative;\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  flex: none;\n  width: 28px;\n  height: 28px;\n  padding: 0;\n  border: none;\n  border-radius: var(--dsw-radius-sm, 6px);\n  background: transparent;\n  color: var(--dsw-alias-label-secondary, #5f6368);\n  line-height: 1;\n  cursor: pointer;\n  transition: background-color 140ms ease, color 140ms ease;\n}\n\n.dsh-mneko-header-btn:hover {\n  background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, 0.05));\n  color: var(--dsw-alias-label-primary, #1f1f1f);\n}\n\n.dsh-mneko-header-btn.is-open {\n  background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #4575b4) 12%, transparent);\n  color: var(--dsw-alias-state-business-primary, #4575b4);\n}\n\n.dsh-mneko-header-dot {\n  position: absolute;\n  top: 4px;\n  right: 4px;\n  width: 5.5px;\n  height: 5.5px;\n  border-radius: 9999px;\n  background: var(--dsw-alias-state-success-primary, #34a853);\n  border: 1.25px solid var(--dsw-alias-bg-base, #ffffff);\n  pointer-events: none;\n}\n\n.dsh-mneko-rightbar-body {\n  width: 100%;\n  height: 100%;\n  min-width: 0;\n  min-height: 0;\n  flex: 1 1 auto;\n  display: flex;\n  flex-direction: column;\n  overflow: hidden;\n  background: var(--dsw-alias-bg-base, #ffffff);\n}\n\n.dsh-mneko-tab-title {\n  display: inline-flex;\n  align-items: center;\n  gap: 6px;\n  min-width: 0;\n}\n\n/* Shell overlay container: docked right companion rail -> full-viewport canvas */\n.dsh-mneko-overlay-backdrop {\n  position: fixed;\n  inset: 0;\n  z-index: 40;\n  background: rgba(15, 18, 24, 0.36);\n  backdrop-filter: blur(6px);\n  -webkit-backdrop-filter: blur(6px);\n  animation: dshMnekoFadeIn 160ms ease;\n}\n\n/* Overlay on narrow windows, leaving room for the host close control. */\n.dsh-mneko-drawer:not(.is-fullscreen) {\n  max-width: calc(100vw - 42px);\n}\n\n@media (max-width: 780px) {\n  body[data-dsh-mneko-docked=\"true\"] { padding-right: 0; }\n  .dsh-mneko-resize-handle { display: none; }\n}\n\n.dsh-mneko-drawer {\n  position: fixed;\n  top: 0;\n  right: 0;\n  bottom: 0;\n  z-index: 42;\n  display: flex;\n  flex-direction: column;\n  background: var(--dsw-alias-bg-base, #ffffff);\n  border-left: 1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.1));\n  box-shadow: var(--dsw-shadow-lv3, -12px 0 36px -14px rgba(0, 0, 0, 0.18));\n  transition:\n    top 220ms cubic-bezier(0.22, 1, 0.36, 1),\n    right 220ms cubic-bezier(0.22, 1, 0.36, 1),\n    bottom 220ms cubic-bezier(0.22, 1, 0.36, 1),\n    left 220ms cubic-bezier(0.22, 1, 0.36, 1),\n    width 220ms cubic-bezier(0.22, 1, 0.36, 1),\n    border-radius 220ms cubic-bezier(0.22, 1, 0.36, 1),\n    box-shadow 220ms ease;\n  overflow: hidden;\n}\n\n.dsh-mneko-drawer.is-dragging {\n  transition: none;\n  user-select: none;\n}\n\n.dsh-mneko-drawer.is-hidden {\n  display: none;\n}\n\n.dsh-mneko-drawer.is-fullscreen {\n  top: 14px;\n  right: 14px;\n  bottom: 14px;\n  left: 14px;\n  width: auto !important;\n  border: 1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.12));\n  border-radius: 16px;\n  box-shadow: 0 28px 68px -18px rgba(0, 0, 0, 0.32);\n}\n\n.dsh-mneko-resize-handle {\n  position: absolute;\n  top: 0;\n  left: 0;\n  bottom: 0;\n  width: 8px;\n  cursor: col-resize;\n  z-index: 6;\n  touch-action: none;\n}\n\n.dsh-mneko-resize-handle::after {\n  content: '';\n  position: absolute;\n  top: 50%;\n  left: 2px;\n  width: 3px;\n  height: 36px;\n  border-radius: 9999px;\n  transform: translateY(-50%);\n  background: var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.16));\n  opacity: 0;\n  transition: opacity 160ms ease, background-color 160ms ease;\n}\n\n.dsh-mneko-resize-handle:hover::after,\n.dsh-mneko-drawer.is-dragging .dsh-mneko-resize-handle::after {\n  opacity: 1;\n  background: var(--dsw-alias-state-business-primary, #4575b4);\n}\n\n.dsh-mneko-edge-close {\n  position: fixed;\n  top: 12px;\n  z-index: 43;\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  width: 26px;\n  height: 26px;\n  border-radius: 9999px;\n  border: 1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.12));\n  background: var(--dsw-alias-bg-base, #ffffff);\n  color: var(--dsw-alias-label-secondary, #5f6368);\n  box-shadow: 0 4px 12px -4px rgba(0, 0, 0, 0.16);\n  cursor: pointer;\n  transition: background-color 140ms ease, color 140ms ease, transform 140ms ease;\n}\n\n.dsh-mneko-edge-close:hover {\n  color: var(--dsw-alias-label-primary, #1f1f1f);\n  transform: scale(1.06);\n}\n\n.dsh-mneko-model-offer {\n  flex: 0 1 auto;\n  padding: 14px 16px;\n  overflow-y: auto;\n  max-height: 45%;\n  color: var(--dsw-alias-label-primary, #1f1f1f);\n  background: var(--dsw-alias-bg-base, #fff);\n  border-bottom: 1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.12));\n  font: 13px/1.55 var(--dsw-font-family, -apple-system, sans-serif);\n}\n.dsh-mneko-model-offer strong { display: block; margin-bottom: 4px; }\n.dsh-mneko-model-offer .dsh-mneko-offline-actions { margin-top: 10px; justify-content: flex-start; }\n.dsh-mneko-iframe-wrap {\n  position: relative;\n  display: flex;\n  flex-direction: column;\n  flex: 1 1 auto;\n  min-height: 0;\n  width: 100%;\n  height: 0;\n}\n\n.dsh-mneko-iframe {\n  flex: 1;\n  min-height: 0;\n  width: 100%;\n  height: 100%;\n  border: 0;\n  display: block;\n  background: transparent;\n}\n\n.dsh-mneko-drag-shield {\n  position: absolute;\n  inset: 0;\n  z-index: 5;\n  cursor: col-resize;\n}\n\n.dsh-mneko-tab-view {\n  width: 100%;\n  height: 100%;\n  min-height: 0;\n  display: flex;\n  flex-direction: column;\n  background: var(--dsw-alias-bg-base, #ffffff);\n}\n\n/* Offline / startup state */\n.dsh-mneko-offline {\n  display: flex;\n  flex-direction: column;\n  align-items: center;\n  justify-content: center;\n  gap: 10px;\n  height: 100%;\n  padding: 28px 24px;\n  text-align: center;\n  color: var(--dsw-alias-label-secondary, #5f6368);\n  font-family: var(--dsw-font-family, -apple-system, BlinkMacSystemFont, \"SF Pro Text\", sans-serif);\n  font-size: 12.5px;\n  line-height: 1.6;\n}\n\n.dsh-mneko-offline-orb {\n  margin-bottom: 2px;\n}\n\n.dsh-mneko-offline-title {\n  font-size: 14px;\n  font-weight: 600;\n  color: var(--dsw-alias-label-primary, #1f1f1f);\n}\n\n.dsh-mneko-offline-desc {\n  max-width: 280px;\n}\n\n.dsh-mneko-offline-err {\n  max-width: 280px;\n  font-size: 11.5px;\n  color: var(--dsw-alias-state-warn-primary, #d97706);\n}\n\n.dsh-mneko-offline-actions {\n  display: flex;\n  flex-wrap: wrap;\n  align-items: center;\n  justify-content: center;\n  gap: 8px;\n  margin-top: 4px;\n}\n\n.dsh-mneko-link-btn {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  box-sizing: border-box;\n  text-decoration: none;\n}\n\n.dsh-mneko-btn-primary {\n  height: 30px;\n  padding: 0 14px;\n  border-radius: 9999px;\n  border: 0;\n  background: var(--dsw-alias-state-business-primary, #4575b4);\n  color: #ffffff;\n  font-size: 12px;\n  font-weight: 500;\n  cursor: pointer;\n  transition: filter 140ms ease, opacity 140ms ease;\n}\n\n.dsh-mneko-btn-primary:hover:not(:disabled) {\n  filter: brightness(1.06);\n}\n\n.dsh-mneko-btn-primary:disabled {\n  opacity: 0.55;\n  cursor: default;\n}\n\n.dsh-mneko-btn-ghost {\n  height: 30px;\n  padding: 0 12px;\n  border-radius: 9999px;\n  border: 1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.14));\n  background: transparent;\n  color: var(--dsw-alias-label-primary, #1f1f1f);\n  font-size: 12px;\n  cursor: pointer;\n  transition: background-color 140ms ease;\n}\n\n.dsh-mneko-btn-ghost:hover:not(:disabled) {\n  background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, 0.05));\n}\n\n@keyframes dshMnekoFadeIn {\n  from { opacity: 0; }\n  to { opacity: 1; }\n}\n\n/* Native DSH settings section, including narrow dialog and keyboard input. */\n.dsh-mneko-settings {\n  width: 100%;\n  min-width: 0;\n  min-height: 0;\n  max-height: 100%;\n  overflow: auto;\n  padding: 0 2px 18px;\n  box-sizing: border-box;\n  color: var(--dsw-alias-label-primary, inherit);\n  font: 14px/1.5 var(--dsw-font-family, -apple-system, BlinkMacSystemFont, \"Segoe UI\", sans-serif);\n  --mneko-line: var(--dsw-alias-border-l2, color-mix(in srgb, currentColor 13%, transparent));\n  --mneko-secondary: var(--dsw-alias-label-secondary, color-mix(in srgb, currentColor 65%, transparent));\n}\n.dsh-mneko-settings h3 { margin: 22px 0 9px; font-size: 14px; font-weight: 550; }\n.dsh-mneko-preferences { border: 1px solid var(--mneko-line); border-radius: 16px; padding: 0 16px; }\n.dsh-mneko-option, .dsh-mneko-identity {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 12px;\n}\n.dsh-mneko-option { width: 100%; padding: 15px 0; box-sizing: border-box; text-align: start; }\n.dsh-mneko-option + .dsh-mneko-option { border-top: 1px solid var(--mneko-line); }\n.dsh-mneko-option strong { font-weight: 500; }\n.dsh-mneko-option small, .dsh-mneko-settings p, .dsh-mneko-connection [role=status] {\n  display: block;\n  font-size: 12px;\n  color: var(--mneko-secondary);\n}\n.dsh-mneko-option small { margin-top: 3px; }\n.dsh-mneko-connection { flex-wrap: wrap; gap: 10px; }\n.dsh-mneko-settings .dsh-mneko-identity strong { font-size: 16px; font-weight: 600; }\n.dsh-mneko-identity { gap: 8px; }\n.dsh-mneko-version { margin-inline-start: 7px; }\n.dsh-mneko-settings button { appearance: none; font: inherit; color: inherit; cursor: pointer; margin: 0; background: transparent; border: 0; box-shadow: none; }\n.dsh-mneko-settings .dsh-mneko-connection button {\n  margin-inline-start: auto;\n  padding: 5px 12px;\n  border: 1px solid var(--mneko-line);\n  border-radius: 9px;\n  font-size: 13px;\n}\n.dsh-mneko-option input[role=switch] {\n  appearance: none;\n  -webkit-appearance: none;\n  cursor: pointer;\n  margin: 0;\n  padding: 2px;\n  box-sizing: border-box;\n  flex: 0 0 36px;\n  width: 36px;\n  height: 21px;\n  border-radius: 20px;\n  border: 0;\n  background: color-mix(in srgb, currentColor 23%, transparent);\n  transition: background-color 130ms ease;\n}\n.dsh-mneko-option input[role=switch]:checked { background: var(--dsw-alias-state-business-primary, #4668ee); }\n.dsh-mneko-option input[role=switch]::after {\n  content: \"\";\n  display: block;\n  background: white;\n  box-shadow: 0 1px 3px #0002;\n  width: 17px;\n  height: 17px;\n  border-radius: 50%;\n}\n.dsh-mneko-option input[role=switch]:checked::after { margin-inline-start: 15px; }\n.dsh-mneko-settings :is(input,button):focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary, #4668ee); outline-offset: 2px; }\n.dsh-mneko-settings :disabled { opacity: .55; cursor: default; }\n.dsh-mneko-settings label:has(input:enabled) { cursor: pointer; }\n.dsh-mneko-manage { margin-top: 18px; }\n.dsh-mneko-manage svg { flex: none; color: var(--mneko-secondary); }\n.dsh-mneko-manage:hover, .dsh-mneko-settings .dsh-mneko-connection button:hover { background: var(--dsw-alias-interactive-bg-hover, color-mix(in srgb, currentColor 5%, transparent)); }\n@media (forced-colors: active) {\n  .dsh-mneko-option input[role=switch] { appearance: auto; }\n  .dsh-mneko-option input[role=switch]::after { display: none; }\n}\n";
		// src/client.tsx
		const inject = ["slots", "connection"];
		const MNEKO_SIDEBAR_RIGHT_TAB_ID = "dsh-mneko/panel";
		const MNEKO_SIDEBAR_RIGHT_KIND = "mneko";
		const STYLE_TAG_ID = `${MNEKO_PLUGIN_ID}/client.css`;
		const WIDTH_STORAGE_KEY = "dsh-mneko:panel-width";
		const DEFAULT_PANEL_WIDTH = 440;
		const MIN_PANEL_WIDTH = 360;
		const MAX_PANEL_WIDTH = 680;
		const CORDIS_ISOLATE = Symbol.for("cordis.isolate");
		function getOptionalService(ctx, name) {
			if (!ctx) return void 0;
			if (typeof ctx.get === "function") {
				const value = ctx.get(name);
				if (value !== void 0) return value;
				if (CORDIS_ISOLATE in ctx) return Object.prototype.hasOwnProperty.call(ctx, name) ? ctx[name] : void 0;
			}
			return ctx[name];
		}
		function isZhLocale(ctx) {
			const locale = getOptionalService(ctx, "locale");
			const snap = locale?.getLocale?.() ?? locale?.getSnapshot?.();
			const ctxLang = (typeof snap === "string" ? snap : snap?.active) ?? locale?.current?.getSnapshot?.() ?? locale?.language;
			if (typeof ctxLang === "string" && ctxLang.trim()) return ctxLang.trim().toLowerCase().startsWith("zh");
			if (typeof document !== "undefined") {
				const docLang = document.documentElement?.lang?.trim();
				if (docLang) return docLang.toLowerCase().startsWith("zh");
			}
			if (typeof navigator !== "undefined" && typeof navigator.language === "string" && navigator.language.trim()) return navigator.language.trim().toLowerCase().startsWith("zh");
			return true;
		}
		function MnekoGuideIcon({ size = 24, className }) {
			const numeric = typeof size === "number" ? size : Number(size);
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(MnekoMark, {
				size: Number.isFinite(numeric) && numeric > 0 ? numeric : 24,
				className
			});
		}
		function parseNavigationParams(raw) {
			if (!raw || typeof raw !== "object") return void 0;
			const detail = raw;
			if (typeof detail.viewId === "string") {
				const trimmed = detail.viewId.trim();
				if (trimmed && trimmed.length <= 512) return { viewId: trimmed };
			}
			if (detail.pane === "settings" || detail.pane === "topics") return { pane: detail.pane };
		}
		function clampWidth(px) {
			const maxAllowed = typeof window !== "undefined" ? Math.min(MAX_PANEL_WIDTH, Math.max(MIN_PANEL_WIDTH, window.innerWidth - 160)) : MAX_PANEL_WIDTH;
			return Math.max(MIN_PANEL_WIDTH, Math.min(maxAllowed, Math.round(px)));
		}
		function readStoredWidth() {
			try {
				const raw = localStorage.getItem(WIDTH_STORAGE_KEY);
				const parsed = raw ? Number(raw) : NaN;
				if (Number.isFinite(parsed) && parsed >= MIN_PANEL_WIDTH) return clampWidth(parsed);
			} catch {}
			return DEFAULT_PANEL_WIDTH;
		}
		function isDarkThemeActive() {
			if (typeof document === "undefined") return false;
			return document.body.hasAttribute("data-ds-dark-theme");
		}
		function readDshThemeVars() {
			if (typeof window === "undefined" || typeof document === "undefined") return {};
			const cs = window.getComputedStyle(document.body);
			const pick = (name) => {
				const val = cs.getPropertyValue(name).trim();
				return val && val.length <= 64 ? val : void 0;
			};
			const map = {};
			const assign = (target, source) => {
				const val = pick(source);
				if (val) map[target] = val;
			};
			assign("--background", "--dsw-alias-bg-base");
			assign("--card", "--dsw-alias-bg-base");
			assign("--foreground", "--dsw-alias-label-primary");
			assign("--muted-foreground", "--dsw-alias-label-secondary");
			assign("--border", "--dsw-alias-border-l2");
			assign("--card-border", "--dsw-alias-border-l1");
			assign("--primary", "--dsw-alias-state-business-primary");
			assign("--success", "--dsw-alias-state-success-primary");
			assign("--warning", "--dsw-alias-state-warn-primary");
			return map;
		}
		function useDshTheme() {
			const [state, setState] = (0, react.useState)(() => ({
				dark: isDarkThemeActive(),
				vars: readDshThemeVars()
			}));
			(0, react.useEffect)(() => {
				if (typeof document === "undefined") return;
				const sync = () => {
					const dark = isDarkThemeActive();
					const vars = readDshThemeVars();
					setState((prev) => {
						if (prev.dark === dark && JSON.stringify(prev.vars) === JSON.stringify(vars)) return prev;
						return {
							dark,
							vars
						};
					});
				};
				sync();
				const observer = new MutationObserver(sync);
				observer.observe(document.body, {
					attributes: true,
					attributeFilter: [
						"data-ds-dark-theme",
						"class",
						"style"
					]
				});
				return () => observer.disconnect();
			}, []);
			return state;
		}
		function resolveActiveWorkspace(sessions, workspaces, explicitSessionId) {
			const sid = explicitSessionId || sessions?.current;
			const session = sid ? sessions?.byId?.[sid] : void 0;
			if (session?.cwd && session.cwd.trim()) return session.cwd.trim();
			const wsId = session?.workspaceId || workspaces?.recentWorkspaceId;
			if (wsId && Array.isArray(workspaces?.items)) {
				const found = workspaces.items.find((item) => (item?.workspaceId ?? item?.id) === wsId);
				if (found?.path && found.path.trim()) return found.path.trim();
			}
		}
		var MnekoUiController = class {
			rpc;
			state = {
				open: false,
				fullscreen: false,
				hasOpened: false,
				width: readStoredWidth(),
				status: null,
				starting: false,
				installing: false,
				checkingUpdate: false,
				updateChecked: false
			};
			listeners = /* @__PURE__ */ new Set();
			refreshInFlight = null;
			pollTimer = null;
			sidebarRight = null;
			pendingMountUnsub = null;
			disposed = false;
			constructor(rpc) {
				this.rpc = rpc;
			}
			attachSidebarRight(sidebarRight) {
				this.sidebarRight = sidebarRight;
				const syncOpenState = () => {
					if (!this.sidebarRight) return;
					const isOpen = Boolean(this.sidebarRight.isExpanded?.() && this.sidebarRight.active?.()?.kind === "mneko");
					if (this.state.open !== isOpen) this.update({ open: isOpen });
				};
				const unsubMounted = sidebarRight?.mounted?.subscribe?.(syncOpenState);
				const unsubTabs = sidebarRight?.openTabs?.subscribe?.(syncOpenState);
				syncOpenState();
				return () => {
					unsubMounted?.();
					unsubTabs?.();
					this.clearPendingMountOpen();
					if (this.sidebarRight === sidebarRight) this.sidebarRight = null;
				};
			}
			hasNativeSidebar() {
				return this.sidebarRight !== null;
			}
			isPanelOpen() {
				if (this.sidebarRight) return Boolean(this.sidebarRight.isExpanded?.() && this.sidebarRight.active?.()?.kind === "mneko");
				return this.state.open;
			}
			clearPendingMountOpen() {
				if (this.pendingMountUnsub) {
					const fn = this.pendingMountUnsub;
					this.pendingMountUnsub = null;
					fn();
				}
			}
			openNativeTab(params) {
				const sr = this.sidebarRight;
				if (!sr) return;
				this.clearPendingMountOpen();
				const commitOpen = () => {
					try {
						sr.openTab(MNEKO_SIDEBAR_RIGHT_KIND, params ? { params } : void 0);
						this.update({
							open: true,
							hasOpened: true,
							selection: params
						});
					} catch {}
				};
				if (!sr.mounted || sr.mounted.getSnapshot() !== void 0) {
					commitOpen();
					return;
				}
				this.update({ selection: params });
				let timer;
				const unsub = sr.mounted.subscribe(() => {
					if (sr.mounted?.getSnapshot() === void 0) return;
					this.clearPendingMountOpen();
					commitOpen();
				});
				timer = setTimeout(() => {
					this.clearPendingMountOpen();
				}, 3e3);
				this.pendingMountUnsub = () => {
					if (timer) clearTimeout(timer);
					unsub();
				};
			}
			navigateOrToggle = (params) => {
				if (this.state.status?.preferences?.enabled === false) return;
				if (this.sidebarRight) {
					const sr = this.sidebarRight;
					const hasSessionMounted = !sr.mounted || sr.mounted.getSnapshot() !== void 0;
					if (!params && hasSessionMounted && sr.isExpanded?.() && sr.active?.()?.kind === "mneko") {
						this.clearPendingMountOpen();
						sr.toggleExpanded?.();
						this.update({
							open: false,
							fullscreen: false
						});
						return;
					}
					this.openNativeTab(params);
					this.refresh(true);
					return;
				}
				if (!params && this.state.open) {
					this.close();
					return;
				}
				this.update({
					open: true,
					hasOpened: true,
					...params && "pane" in params ? { fullscreen: false } : {},
					selection: params
				});
				this.refresh(true);
			};
			useHostModel = async (confirm) => {
				const reply = await this.rpc.call(MNEKO_RPC_CHANNEL, confirm ? "use-deepseek" : "model-offer", confirm ? { confirmed: true } : {});
				return reply.ok && reply.value === true;
			};
			getSnapshot = () => this.state;
			subscribe = (listener) => {
				this.listeners.add(listener);
				return () => this.listeners.delete(listener);
			};
			update(patch) {
				this.state = {
					...this.state,
					...patch
				};
				for (const listener of this.listeners) listener();
			}
			toggle = () => {
				this.navigateOrToggle();
			};
			open = (viewId) => {
				if (this.state.status?.preferences?.enabled === false) return;
				const params = viewId ? { viewId } : void 0;
				if (this.sidebarRight) {
					this.openNativeTab(params);
					this.refresh(true);
					return;
				}
				this.update({
					open: true,
					hasOpened: true,
					selection: params
				});
				this.refresh(true);
			};
			openPage = (pane) => {
				if (this.state.status?.preferences?.enabled === false) return;
				if (this.sidebarRight) {
					this.openNativeTab({ pane });
					this.refresh(true);
					return;
				}
				this.update({
					open: true,
					hasOpened: true,
					fullscreen: false,
					selection: { pane }
				});
				this.refresh(true);
			};
			change = async (key, value) => {
				const current = this.state.status?.preferences;
				if (this.disposed || !current?.writable || this.state.saving || current[key] === value) return;
				this.update({
					saving: key,
					preferenceError: void 0
				});
				try {
					await this.rpc.call(MNEKO_RPC_CHANNEL, "set-preference", {
						key,
						value
					}).catch(() => void 0);
					if (this.disposed) return;
					await this.refreshInFlight;
					await this.refresh();
					if (this.state.status?.preferences?.[key] !== value) this.update({ preferenceError: "设置未生效，请重新检测后再试。" });
				} finally {
					if (!this.disposed) this.update({ saving: void 0 });
				}
			};
			close = () => {
				this.clearPendingMountOpen();
				if (this.sidebarRight && this.sidebarRight.isExpanded?.() && this.sidebarRight.active?.()?.kind === "mneko") this.sidebarRight.toggleExpanded?.();
				this.update({
					open: false,
					fullscreen: false
				});
			};
			setFullscreen = (fullscreen) => {
				this.update({
					fullscreen,
					...fullscreen ? {
						open: true,
						hasOpened: true
					} : {}
				});
			};
			setWidth = (px) => {
				const clamped = clampWidth(px);
				if (clamped === this.state.width) return;
				this.update({ width: clamped });
				try {
					localStorage.setItem(WIDTH_STORAGE_KEY, String(clamped));
				} catch {}
			};
			refresh = async (connect = false) => {
				if (this.disposed) return;
				if (this.refreshInFlight) return this.refreshInFlight;
				const task = (async () => {
					try {
						const theme = isDarkThemeActive() ? "dark" : "light";
						const res = await this.rpc.call(MNEKO_RPC_CHANNEL, connect ? "connect" : "discover", { theme });
						if (this.disposed) return;
						if (res.ok && res.value && typeof res.value === "object") {
							const status = res.value;
							const disabled = status.preferences?.enabled === false;
							this.update({
								status,
								...status.online ? { statusError: void 0 } : {},
								...disabled ? {
									open: false,
									hasOpened: false,
									fullscreen: false,
									selection: void 0
								} : {}
							});
							if (!status.online && status.appInstalled === false && !this.state.updateInfo && !this.state.checkingUpdate) this.checkUpdate(true);
						} else if (!res.ok) this.update({ statusError: res.error?.message || "无法连接 DSH Mneko 宿主通道" });
					} catch (err) {
						if (!this.disposed) this.update({ statusError: err instanceof Error ? err.message : String(err) });
					}
				})().finally(() => {
					this.refreshInFlight = null;
				});
				this.refreshInFlight = task;
				return task;
			};
			startLocal = async () => {
				if (this.disposed || this.state.starting || this.state.installing) return;
				this.update({
					starting: true,
					statusError: void 0
				});
				try {
					const theme = isDarkThemeActive() ? "dark" : "light";
					const res = await this.rpc.call(MNEKO_RPC_CHANNEL, "start", { theme });
					if (this.disposed) return;
					if (res.ok && res.value && typeof res.value === "object") {
						const status = res.value;
						this.update({
							status,
							starting: false,
							statusError: status.online ? void 0 : status.error || "未能启动本地 Mneko 服务，请确认已安装 Mneko。"
						});
					} else this.update({
						starting: false,
						statusError: !res.ok ? res.error?.message || "启动本地 Mneko 失败" : "启动本地 Mneko 失败"
					});
				} catch (err) {
					if (!this.disposed) this.update({
						starting: false,
						statusError: err instanceof Error ? err.message : String(err)
					});
				}
			};
			checkUpdate = async (silent = false) => {
				if (this.disposed || this.state.checkingUpdate || this.state.installing) return;
				this.update({
					checkingUpdate: true,
					...!silent ? { statusError: void 0 } : {}
				});
				try {
					const res = await this.rpc.call(MNEKO_RPC_CHANNEL, "check-app-update", {});
					if (this.disposed) return;
					if (res.ok && res.value && typeof res.value === "object") this.update({
						checkingUpdate: false,
						updateChecked: !silent ? true : this.state.updateChecked,
						updateInfo: res.value
					});
					else this.update({
						checkingUpdate: false,
						...!silent ? { statusError: !res.ok ? res.error?.message || "检查更新失败" : "检查更新失败" } : {}
					});
				} catch (err) {
					if (!this.disposed) this.update({
						checkingUpdate: false,
						...!silent ? { statusError: err instanceof Error ? err.message : String(err) } : {}
					});
				}
			};
			installLocal = async () => {
				if (this.disposed || this.state.installing || this.state.starting || this.state.status?.installingRuntime) return;
				this.update({
					installing: true,
					statusError: void 0
				});
				try {
					const theme = isDarkThemeActive() ? "dark" : "light";
					const res = await this.rpc.call(MNEKO_RPC_CHANNEL, "install-app", {
						confirmed: true,
						theme
					});
					if (this.disposed) return;
					if (res.ok && res.value && typeof res.value === "object") {
						const status = res.value;
						const ver = status.appVersion || status.version;
						this.update({
							status,
							installing: false,
							...status.online ? {
								statusError: void 0,
								updateChecked: true,
								...this.state.updateInfo ? { updateInfo: {
									...this.state.updateInfo,
									appInstalled: true,
									...ver ? { currentVersion: ver } : {},
									updateAvailable: false
								} } : {}
							} : { statusError: status.error || "未能安装并启动 Mneko 桌面端。" }
						});
					} else this.update({
						installing: false,
						statusError: !res.ok ? res.error?.message || "安装 Mneko 桌面端失败" : "安装 Mneko 桌面端失败"
					});
				} catch (err) {
					if (!this.disposed) this.update({
						installing: false,
						statusError: err instanceof Error ? err.message : String(err)
					});
				}
			};
			startBackgroundProbe() {
				this.refresh(true);
				this.pollTimer = setInterval(() => {
					if (this.disposed || this.state.installing || this.state.starting) return;
					if (!this.state.status?.online && this.state.status?.preferences?.enabled !== false) this.refresh();
				}, 15e3);
				return () => {
					this.disposed = true;
					this.clearPendingMountOpen();
					if (this.pollTimer) {
						clearInterval(this.pollTimer);
						this.pollTimer = null;
					}
				};
			}
		};
		function renderInstallActions(status, updateInfo, installing, starting, onInstall) {
			if (!status || status.online || status.canAutoStart || !status.canInstallRuntime) return null;
			const busy = installing || starting || status.installingRuntime;
			if (updateInfo && !updateInfo.canAutoInstall) {
				const href = updateInfo.releaseUrl || status.releaseUrl;
				return href ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("a", {
					className: "dsh-mneko-btn-primary dsh-mneko-link-btn",
					href,
					target: "_blank",
					rel: "noopener noreferrer",
					"data-testid": "dsh-mneko-release-link",
					children: "前往下载桌面端"
				}) : null;
			}
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
				type: "button",
				className: "dsh-mneko-btn-primary",
				disabled: busy,
				onClick: onInstall,
				"data-testid": "dsh-mneko-install-btn",
				children: busy ? "正在安装并启动…" : "安装并启动"
			});
		}
		function MnekoSidebarFooterAction({ wide, controller }) {
			const snap = (0, react.useSyncExternalStore)(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
			if (snap.status?.preferences?.enabled === false) return null;
			const online = Boolean(snap.status?.online);
			const isOpen = controller.isPanelOpen();
			const label = online ? "Mneko（已连接）" : "Mneko";
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
				type: "button",
				className: `dsh-mneko-footer-btn ${wide ? "" : "is-rail"} ${isOpen ? "is-open" : ""}`,
				onClick: controller.toggle,
				title: `${label} (⌥M)`,
				"aria-label": label,
				"aria-pressed": isOpen,
				"data-testid": "dsh-mneko-sidebar-btn",
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
					className: "dsh-mneko-footer-icon",
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(MnekoMark, { size: 18 }), !wide && online && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { className: "dsh-mneko-rail-dot" })]
				}), wide ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					className: "dsh-mneko-footer-label",
					children: "Mneko"
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { className: `dsh-mneko-status-dot ${online ? "is-online" : ""}` })] }) : null]
			});
		}
		function MnekoHeaderUtility({ controller }) {
			const snap = (0, react.useSyncExternalStore)(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
			if (snap.status?.preferences?.enabled === false) return null;
			const online = Boolean(snap.status?.online);
			const isOpen = controller.isPanelOpen();
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
				type: "button",
				className: `dsh-mneko-header-btn ${isOpen ? "is-open" : ""}`,
				onClick: controller.toggle,
				title: "打开或收起 Mneko (⌥M)",
				"aria-label": online ? "Mneko（已连接）" : "Mneko",
				"aria-pressed": isOpen,
				"data-testid": "dsh-mneko-header-btn",
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(MnekoMark, { size: 17 }), online ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { className: "dsh-mneko-header-dot" }) : null]
			});
		}
		function MnekoRightSidebarTabTitle({ useTabInfo }) {
			const info = useTabInfo?.();
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
				className: "dsh-mneko-tab-title",
				"data-testid": "dsh-mneko-tab-title",
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(MnekoMark, { size: 14 }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: info?.tab?.title || "Mneko" })]
			});
		}
		function MnekoRightSidebarTab({ controller, sidebarRight, useTabInfo, sessionId, useSessions, useWorkspaces }) {
			const snap = (0, react.useSyncExternalStore)(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
			const theme = useDshTheme();
			const info = useTabInfo?.();
			const containerRef = (0, react.useRef)(null);
			const frameRef = (0, react.useRef)(null);
			const sessions = useSessions ? useSessions((s) => s) : void 0;
			const workspaces = useWorkspaces ? useWorkspaces((w) => w) : void 0;
			const workspace = (0, react.useMemo)(() => resolveActiveWorkspace(sessions, workspaces, sessionId), [
				sessions,
				workspaces,
				sessionId
			]);
			const navRevision = info?.tab?.navigation?.revision ?? 0;
			const navParams = info?.tab?.navigation?.params;
			const selection = (0, react.useMemo)(() => {
				return parseNavigationParams(navParams) ?? snap.selection;
			}, [
				navRevision,
				navParams,
				snap.selection
			]);
			(0, react.useEffect)(() => {
				return info?.tab?.actions?.bindCommands?.({ refresh: () => {
					controller.refresh(true);
				} });
			}, [info?.tab?.actions, controller]);
			(0, react.useEffect)(() => {
				if (info?.tab?.visible !== false) controller.refresh(true);
			}, [controller, info?.tab?.visible]);
			const sidebarFullscreen = info?.sidebar?.fullscreen;
			(0, react.useEffect)(() => {
				if (typeof sidebarFullscreen !== "boolean") return;
				frameRef.current?.setMode(sidebarFullscreen ? "field" : "companion");
			}, [sidebarFullscreen]);
			const onFullscreenChange = (0, react.useCallback)((wantFullscreen) => {
				if (!sidebarRight?.toggleFullscreen) return;
				if (typeof sidebarFullscreen === "boolean" && sidebarFullscreen === wantFullscreen) return;
				const target = sidebarRight.focusedTarget?.(containerRef.current) ?? sidebarRight.commandTarget?.(containerRef.current) ?? sidebarRight.commandTarget?.(null);
				if (target !== void 0) sidebarRight.toggleFullscreen(target);
				else if (!sidebarRight.commandTarget) sidebarRight.toggleFullscreen();
			}, [sidebarRight, sidebarFullscreen]);
			const embedUrl = snap.status?.online ? snap.status.embedUrl ?? null : null;
			const installing = Boolean(snap.installing || snap.status?.installingRuntime);
			const installActions = renderInstallActions(snap.status, snap.updateInfo, installing, snap.starting, controller.installLocal);
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				ref: containerRef,
				className: "dsh-mneko-rightbar-body",
				"data-testid": "dsh-mneko-rightbar-tab",
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(MnekoEmbedFrame, {
					ref: frameRef,
					embedUrl,
					dark: theme.dark,
					themeVars: theme.vars,
					selection,
					workspace,
					canAutoStart: Boolean(snap.status?.canAutoStart),
					starting: snap.starting,
					installing,
					installActions,
					statusError: snap.statusError,
					onStartLocal: controller.startLocal,
					onRetryDiscover: () => void controller.refresh(true),
					onFullscreenChange
				})
			});
		}
		function MnekoOverlaySurface({ controller, useSessions, useWorkspaces }) {
			const snap = (0, react.useSyncExternalStore)(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
			const theme = useDshTheme();
			const frameRef = (0, react.useRef)(null);
			const [dragging, setDragging] = (0, react.useState)(false);
			const sessions = useSessions ? useSessions((s) => s) : void 0;
			const workspaces = useWorkspaces ? useWorkspaces((w) => w) : void 0;
			const activeWorkspace = (0, react.useMemo)(() => resolveActiveWorkspace(sessions, workspaces), [sessions, workspaces]);
			const exitFullscreen = (0, react.useCallback)(() => {
				frameRef.current?.setMode("companion");
				controller.setFullscreen(false);
			}, [controller]);
			(0, react.useEffect)(() => {
				if (typeof document === "undefined") return;
				if (snap.open && !snap.fullscreen) {
					document.body.dataset.dshMnekoDocked = "true";
					document.body.style.setProperty("--dsh-mneko-dock-width", `${snap.width}px`);
					if (dragging) document.body.dataset.dshMnekoDragging = "true";
					else delete document.body.dataset.dshMnekoDragging;
				} else {
					delete document.body.dataset.dshMnekoDocked;
					delete document.body.dataset.dshMnekoDragging;
					document.body.style.removeProperty("--dsh-mneko-dock-width");
				}
				return () => {
					delete document.body.dataset.dshMnekoDocked;
					delete document.body.dataset.dshMnekoDragging;
					document.body.style.removeProperty("--dsh-mneko-dock-width");
				};
			}, [
				snap.open,
				snap.fullscreen,
				snap.width,
				dragging
			]);
			(0, react.useEffect)(() => {
				if (snap.status?.preferences?.enabled === false) return;
				const onKeyDown = (e) => {
					if (e.key === "Escape" && snap.open && snap.fullscreen) {
						e.preventDefault();
						exitFullscreen();
					}
				};
				window.addEventListener("keydown", onKeyDown);
				return () => window.removeEventListener("keydown", onKeyDown);
			}, [
				snap.open,
				snap.fullscreen,
				exitFullscreen,
				snap.status?.preferences?.enabled
			]);
			const onResizeStart = (0, react.useCallback)((ev) => {
				if (snap.fullscreen) return;
				ev.preventDefault();
				ev.currentTarget.setPointerCapture(ev.pointerId);
				setDragging(true);
				const onMove = (moveEv) => {
					controller.setWidth(window.innerWidth - moveEv.clientX);
				};
				const onEnd = () => {
					setDragging(false);
					window.removeEventListener("pointermove", onMove);
					window.removeEventListener("pointerup", onEnd);
					window.removeEventListener("pointercancel", onEnd);
				};
				window.addEventListener("pointermove", onMove);
				window.addEventListener("pointerup", onEnd);
				window.addEventListener("pointercancel", onEnd);
			}, [snap.fullscreen, controller]);
			if (!snap.open && !snap.hasOpened || snap.status?.preferences?.enabled === false) return null;
			const embedUrl = snap.status?.online ? snap.status.embedUrl ?? null : null;
			const installing = Boolean(snap.installing || snap.status?.installingRuntime);
			const installActions = renderInstallActions(snap.status, snap.updateInfo, installing, snap.starting, controller.installLocal);
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
				snap.open && snap.fullscreen ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					className: "dsh-mneko-overlay-backdrop",
					onClick: exitFullscreen,
					"data-testid": "dsh-mneko-fullscreen-backdrop"
				}) : null,
				snap.open && !snap.fullscreen ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
					type: "button",
					className: "dsh-mneko-edge-close",
					style: { right: `min(${snap.width + 8}px, 100vw - 34px)` },
					onClick: controller.close,
					title: "关闭 Mneko 面板",
					"aria-label": "关闭 Mneko 面板",
					"data-testid": "dsh-mneko-close-btn",
					children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("svg", {
						viewBox: "0 0 16 16",
						width: "12",
						height: "12",
						fill: "none",
						stroke: "currentColor",
						strokeWidth: "1.7",
						strokeLinecap: "round",
						children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M4.5 4.5l7 7M11.5 4.5l-7 7" })
					})
				}) : null,
				/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("aside", {
					className: [
						"dsh-mneko-drawer",
						snap.open ? "" : "is-hidden",
						snap.fullscreen ? "is-fullscreen" : "",
						dragging ? "is-dragging" : ""
					].filter(Boolean).join(" "),
					style: snap.fullscreen ? void 0 : { width: `${snap.width}px` },
					"aria-label": "Mneko",
					"data-testid": "dsh-mneko-drawer",
					"data-fullscreen": snap.fullscreen ? "true" : "false",
					children: [!snap.fullscreen ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: "dsh-mneko-resize-handle",
						onPointerDown: onResizeStart,
						title: "拖拽调整宽度"
					}) : null, /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "dsh-mneko-iframe-wrap",
						children: [dragging ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", { className: "dsh-mneko-drag-shield" }) : null, /* @__PURE__ */ (0, react_jsx_runtime.jsx)(MnekoEmbedFrame, {
							ref: frameRef,
							embedUrl,
							dark: theme.dark,
							themeVars: theme.vars,
							selection: snap.selection,
							workspace: activeWorkspace,
							canAutoStart: Boolean(snap.status?.canAutoStart),
							starting: snap.starting,
							installing,
							installActions,
							statusError: snap.statusError,
							onStartLocal: controller.startLocal,
							onRetryDiscover: () => void controller.refresh(true),
							onFullscreenChange: controller.setFullscreen
						})]
					})]
				})
			] });
		}
		function mountClientStyle() {
			if (typeof document === "undefined") return () => {};
			let tag = document.querySelector(`style[data-plugin-css=${JSON.stringify(STYLE_TAG_ID)}]`);
			const created = !tag;
			if (!tag) {
				tag = document.createElement("style");
				tag.dataset.plugin = MNEKO_PLUGIN_ID;
				tag.dataset.pluginCss = STYLE_TAG_ID;
				document.head.appendChild(tag);
			}
			tag.textContent = _dsh_mneko_client_css_default;
			return () => {
				if (created && tag?.parentNode) tag.parentNode.removeChild(tag);
			};
		}
		function apply(ctx) {
			ctx.effect(mountClientStyle, "dsh-mneko: client styles");
			const controller = new MnekoUiController(ctx.connection.rpc);
			ctx.effect(() => controller.startBackgroundProbe(), "dsh-mneko: runtime discovery");
			ctx.effect(() => {
				if (typeof window === "undefined") return;
				const onOpen = (event) => {
					if (controller.getSnapshot().status?.preferences?.enabled === false) return;
					const detail = event.detail;
					const rawViewId = detail?.viewId;
					const rawPane = detail?.pane;
					if (rawViewId != null && (typeof rawViewId !== "string" || !rawViewId.trim() || rawViewId.length > 512)) return;
					if (rawPane != null && rawPane !== "settings" && rawPane !== "topics") return;
					const params = parseNavigationParams(detail);
					controller.navigateOrToggle(params);
					event.preventDefault();
				};
				const onKeyDown = (e) => {
					if (controller.getSnapshot().status?.preferences?.enabled === false) return;
					if (e.altKey && !e.metaKey && !e.ctrlKey && e.code === "KeyM") {
						e.preventDefault();
						controller.toggle();
					}
				};
				window.addEventListener("dsh-mneko:open", onOpen);
				window.addEventListener("keydown", onKeyDown);
				return () => {
					window.removeEventListener("dsh-mneko:open", onOpen);
					window.removeEventListener("keydown", onKeyDown);
				};
			}, "dsh-mneko: open topic & shortcut");
			ctx.on("connection/reset", () => {
				controller.refresh();
			});
			ctx.slots.inject("sidebar.footer.action", () => ctx.slots.register({
				name: "sidebar.footer.action",
				id: "mneko",
				order: 20,
				inject: () => ({ controller })
			}, MnekoSidebarFooterAction));
			ctx.slots.inject("conversation.session.header.utilities", () => ctx.slots.register({
				name: "conversation.session.header.utilities",
				id: "mneko",
				order: 20,
				inject: () => ({ controller })
			}, MnekoHeaderUtility));
			ctx.slots.inject("settings.section", () => ctx.slots.register({
				name: "settings.section",
				id: "mneko",
				order: 30,
				label: () => "Mneko",
				inject: () => ({ controller })
			}, MnekoSettings));
			ctx.slots.inject("settings.section.icon", () => ctx.slots.register({
				name: "settings.section.icon",
				id: "mneko"
			}, MnekoSettingsIcon));
			ctx.effect(() => {
				let cleanupSurface;
				let activeMode = null;
				const resolveServices = () => {
					const sidebarRightTabs = getOptionalService(ctx, "sidebarRightTabs");
					const sidebarRight = getOptionalService(ctx, "sidebarRight");
					return sidebarRightTabs && sidebarRight ? {
						sidebarRightTabs,
						sidebarRight
					} : null;
				};
				const reconcileSurface = () => {
					if (!(controller.getSnapshot().status?.preferences?.enabled !== false)) {
						if (activeMode !== "disabled") {
							cleanupSurface?.();
							cleanupSurface = void 0;
							activeMode = "disabled";
						}
						return;
					}
					const native = resolveServices();
					if (native) {
						if (activeMode === "native") return;
						cleanupSurface?.();
						const { sidebarRightTabs, sidebarRight } = native;
						const detachController = controller.attachSidebarRight(sidebarRight);
						const disposeType = sidebarRightTabs.register({
							id: MNEKO_SIDEBAR_RIGHT_TAB_ID,
							kind: MNEKO_SIDEBAR_RIGHT_KIND,
							keepMounted: true,
							title: () => "Mneko",
							guide: [{
								id: MNEKO_SIDEBAR_RIGHT_KIND,
								order: 45,
								title: () => "Mneko",
								description: () => isZhLocale(ctx) ? "浏览对话主题、原文脉络与交办任务" : "Browse conversation topics, source threads, and tasks",
								icon: MnekoGuideIcon
							}]
						});
						const disposeTabBody = ctx.slots.inject("sidebar.right.pane.tab", () => ctx.slots.register({
							name: "sidebar.right.pane.tab",
							key: MNEKO_SIDEBAR_RIGHT_TAB_ID,
							inject: () => ({
								controller,
								sidebarRight
							})
						}, MnekoRightSidebarTab));
						const disposeTabTitle = ctx.slots.inject("sidebar.right.pane.tab.title", () => ctx.slots.register({
							name: "sidebar.right.pane.tab.title",
							key: MNEKO_SIDEBAR_RIGHT_TAB_ID,
							inject: () => ({ controller })
						}, MnekoRightSidebarTabTitle));
						activeMode = "native";
						cleanupSurface = () => {
							disposeTabTitle();
							disposeTabBody();
							disposeType();
							detachController();
						};
					} else {
						if (activeMode === "overlay") return;
						cleanupSurface?.();
						const disposeOverlay = ctx.slots.inject("shell.overlay", () => ctx.slots.register({
							name: "shell.overlay",
							id: "mneko",
							order: 35,
							inject: () => ({ controller })
						}, MnekoOverlaySurface));
						activeMode = "overlay";
						cleanupSurface = () => {
							disposeOverlay();
						};
					}
				};
				reconcileSurface();
				const unsubStatus = controller.subscribe(reconcileSurface);
				const unsubService = ctx.on("internal/service", (serviceName) => {
					if (serviceName === "sidebarRight" || serviceName === "sidebarRightTabs") {
						activeMode = null;
						reconcileSurface();
					}
				});
				return () => {
					unsubService();
					unsubStatus();
					cleanupSurface?.();
					cleanupSurface = void 0;
				};
			}, "dsh-mneko: right sidebar integration");
		}
		exports.MNEKO_SIDEBAR_RIGHT_KIND = MNEKO_SIDEBAR_RIGHT_KIND;
		exports.MNEKO_SIDEBAR_RIGHT_TAB_ID = MNEKO_SIDEBAR_RIGHT_TAB_ID;
		exports.MnekoEmbedFrame = MnekoEmbedFrame;
		exports.MnekoUiController = MnekoUiController;
		exports.apply = apply;
		exports.inject = inject;
		return module.exports;
	}
});
