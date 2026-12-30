# 本地登记命令

从源码根目录运行。下列名称和占位值要换成实际的独立审定记录。示例用于说明格式，不是原始工程数据。

```json
{
  "schema": "CFDLens.Adjudication/1",
  "target": "MESH.YPLUS",
  "key": "NEW-R01",
  "type": "F",
  "label": "unlabelled",
  "title": "某壁面的局部近壁值复查",
  "domain": "航空外流",
  "project": "PROJECT-KEY",
  "nativeSHA256": "<原始文件的64位小写十六进制摘要>",
  "observation": "<检查到的现象和定位，不抄软件结论>",
  "basis": "<原始证据及独立复核方法>",
  "locator": "<保存步、区域、对象编号或日志行号>",
  "scope": "<针对的指定壁面和工况>",
  "limit": "<无法确认的部分>"
}
```

B 类还需填写独立审定对象 independent，内含 observed、expected、method 三个非空文本，并使用 positive、negative、abstain 或 inapplicable 标签。新入库工具支持预登记的 52 类目标，范围以 [expectations.cjs](../verification/fixtures/expectations.cjs) 为准。

```powershell
$vault = 'E:\CFDLens-私有证据'
New-Item -ItemType Directory -Path $vault -Force
Get-FileHash -Algorithm SHA256 -LiteralPath 'E:\案例\原档.sim'
node tools/add-case.cjs --input 'E:\案例\CFDLens-engineering.json' --native 'E:\案例\原档.sim' --review 'E:\案例\独立审核.json' --evidence-root $vault
node tools/verify.cjs --extended --evidence-root $vault --case CFDLENS-MESH-021-F-NEW-R01
```

完整回归还需要原基线的各份原始证据。若只有扩展条目和对应原件，可按 ID 运行，不得把缺失的基线标为通过。
