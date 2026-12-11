// 玄奘大學 116 學年度特殊選才單獨招生考試簡章「壹、報考資格及篩選條件」整理（符合任一項即可，需檢附證明）。
const DIV = ['identity', '境外臺生、新住民及其子女、經濟弱勢或實驗教育學生'];
module.exports = {
  school: '玄奘大學',
  sourceUrl: 'https://www.hcu.edu.tw/upload/userfiles/7C38F4ED57614E278365DBC8FA404F1A/files/116%E5%AD%B8%E5%B9%B4%E5%BA%A6%E7%89%B9%E6%AE%8A%E9%81%B8%E6%89%8D%E6%8B%9B%E7%94%9F%E7%B0%A1%E7%AB%A0(1).pdf',
  records: {
    餐旅管理學系: [['contest', '國際或全國廚藝競賽佳作以上'], ['cert', '中餐、西餐或烘焙丙級技術士以上'], ['experience', '廚藝或烘焙等餐旅學習經歷並有證明'], DIV],
    視覺傳達設計學系: [['experience', '設計相關領域學習經歷並有佐證'], ['contest', '國際設計競賽入選以上，或中央機關、直轄市主辦全國設計展演競賽佳作以上'], ['cert', '視覺傳達、網頁設計、電腦軟體應用、印前製程丙級以上，或 TQC、ACA、ACE、Unity 等數位證照'], DIV],
    大眾傳播學系: [['contest', '影視製作相關競賽佳作以上，或全國、國際影視展演競賽入圍'], ['contest', '影視製作專題競賽或全國高中職影視類技藝競賽獲獎'], ['cert', '影視製作相關丙級技術士以上'], ['experience', '影視製作相關學習經歷並有佐證'], DIV],
  },
};
