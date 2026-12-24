# 静态素材来源说明

- `earth-natural.jpg`（1600×800，等距圆柱投影 Equirectangular，经度 `-180° ~ +180°`、纬度 `-90° ~ +90°`）
  - 内容：纯自然地貌与海陆轮廓着色地球底图，不含国界线、政区界线与文字标注。
  - 来源：基于公有领域（Public Domain）自然地貌卫星/高程着色数据（通过 `three-globe` 示例包 `earth-day.jpg` 获取）。
- `src/geo/land-110m.json`（Natural Earth 1:110m Physical Land TopoJSON）
  - 内容：纯自然全球陆地海岸线矢量，不含任何国界线与政区界线，用于前端实时生成七大洲彩色轮廓填充蒙版。
  - 来源：Natural Earth Public Domain（通过 `world-atlas@2.0.2/land-110m.json` 获取）。
- `public/data/world-zh.json`（简体中文合规世界国界 GeoJSON）
  - 内容：按中国标准地图口径校准的 239 个国家/地区简化国界矢量（含台湾/港澳合并、藏南、阿克赛钦、黑瞎子岛、钓鱼岛及南海十段线，WGS84），点击“主要国家”图层时按需懒加载。
  - 来源：`@surbowl/world-geo-json-zh@2.1.5`（The Unlicense 公有领域，与 `chinese-global-compliant-geodata` 全球国界同源）。
