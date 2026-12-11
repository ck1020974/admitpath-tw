// 亞洲大學 116 學年度學士班特殊選才招生簡章「壹拾參、招生學系・報考資格」整理。
// 各系皆以「營隊或訓練經歷、高度興趣或綜合素質具潛能」為門檻，無硬性條件；招 2 名以上學系優先錄取 1 名不同教育資歷學生。
const open = (...items) => ({ logic: 'open', items });
const PRIORITY = ['identity', '招 2 名以上：境外臺生、經濟弱勢、新住民及其子女、實驗教育學生達標者優先錄取 1 名'];
const DESIGN = ['course', '高中期間參加設計領域營隊或訓練'];
module.exports = {
  school: '亞洲大學',
  sourceUrl: 'https://rd.asia.edu.tw/var/file/2/1002/img/8/573249663.pdf',
  records: {
    社會工作學系: open(['course', '高中期間參加社會工作、志願服務營隊或訓練'], ['talent', '對社會工作有高度興趣或具優秀潛能、特殊表現'], PRIORITY),
    資訊工程學系: open(['course', '高中期間參加程式設計營隊或訓練'], ['talent', '對程式設計有高度興趣或資訊科技領域卓越潛能'], PRIORITY),
    '資訊工程學系【資安外加】': open(['course', '高中期間參加資訊安全營隊或訓練'], ['apcs', 'APCS 二級分以上'], ['talent', '資訊科技領域卓越潛能或特殊表現'], PRIORITY),
    資訊傳播學系: open(['course', '高中期間參加程式、影視新聞或數位媒體營隊或訓練'], ['talent', '程式、影視新聞或數位媒體領域卓越潛能'], PRIORITY),
    經營管理學系: open(['course', '高中期間參加商管營隊或訓練'], ['talent', '商管領域卓越潛能或特殊表現'], PRIORITY),
    幼兒教育學系: open(['course', '高中期間參加幼保類營隊或訓練'], ['talent', '幼保領域卓越潛能或特殊表現']),
    數位媒體設計學系: open(DESIGN, ['work', '公開辦理 4 人以內聯展或個展'], ['talent', '藝術設計領域卓越潛能'], PRIORITY),
    創意商品設計學系: open(DESIGN, ['cert', '相關領域證照'], ['talent', '藝術設計領域卓越潛能'], PRIORITY),
    時尚設計學系: open(DESIGN, ['cert', '相關領域證照'], ['talent', '藝術設計領域卓越潛能'], PRIORITY),
    室內設計學系: open(DESIGN, ['cert', '相關領域證照'], ['talent', '藝術設計領域卓越潛能'], PRIORITY),
  },
};
