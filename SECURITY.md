# Data handling

- Use a trusted copy of the viewer and files you have permission to inspect. You can open the extracted page locally. No online account is needed.
- The viewer does not fetch remote dependencies, submit case files or run a solver. The page operates in the current tab and uses browser downloads for exports.
- An embedded digest checks internal consistency. It cannot establish the identity of a file's author, detect coordinated replacement of content and digest, or confirm that an original simulation is unchanged.
- A monitor CSV can contain 100,000 rows within 12 MiB. A compatible report can be up to 96 MiB. Compressed blocks and mesh counts are bounded separately. A large JSON file can consume several times its on-disk size when decoded.
- Review downloads before sharing. An HTML review can contain original curves and a snapshot of the field. A CSV can contain original IDs, geometry locations and loads. A summary JSON can include the claimed source digest.
- For bug reports, share a minimal synthetic CSV, the browser version and reproduction steps. Omit license strings, commercial models and personal data. Use a private reporting channel for sensitive findings.

## 数据处理

本工作台在本机标签页中处理输入。导出的 HTML、CSV 或 JSON 可能包含曲线、空间位置和原始摘要。分享前请自行检查。文件内部摘要用于核对字节一致性，不能单凭它判断数据来源和真实性。

The Windows app keeps its history, temporary files and WebView profile under LocalData in its writable installation. Keep those files private. Mesh JSON can contain native input metadata, filenames, hashes and solved field summaries. Reopening a worksheet restores only editable inputs. Read the matching source separately to display verified native controls or solved fields. Copying suggested settings is a local clipboard action. No solver, remote inference service or SIM editing is involved.


