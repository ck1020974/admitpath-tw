// 逢甲大學 116 學年度學士班特殊選才簡章「學系分則・篩選條件」整理（符合任一條件即可報名）。
const DIV = (who = '境外臺生、新住民及其子女、經濟弱勢、實驗教育、境外學歷且有大型測驗成績') => ['identity', `不同教育資歷：${who}`];
const CHARACTER = ['talent', '優良品格，國內外公益服務獲表揚頒獎'];
const SCORE = ['contest', '高中專業學術科成績優異或國內外相關競賽獲獎'];
const SCIENCE_CLASS = ['class', '就讀科學班或數理資優班'];
const OTHER = (note = '') => ['talent', `其他特殊成就或表現${note}`];
const FOUR = [['talent', '品格：公益服務獲表揚頒獎'], ['contest', '專業：相關學科成績優異或競賽獲獎'], ['contest', '創意：創意或創新活動、競賽獲獎'], ['contest', '世界觀：國際議題或跨國活動獲獎或殊榮'], DIV()];
const SERVICE = ['experience', '國內外社會服務或志工具特殊貢獻或獲獎'];
const NON_SCHOOL_DIV = DIV('境外臺生、新住民及其子女、經濟弱勢、非學校型態實驗教育、境外學歷且有大型測驗成績');
module.exports = {
  school: '逢甲大學',
  sourceUrl: 'https://fengchia-my.sharepoint.com/:b:/g/personal/osra_o365_fcu_edu_tw/IQB-OD6NCgcbTLUvSaMbUxeaAfqaU9aLCdcZraHmmEf7vmQ',
  records: {
    機械與電腦輔助工程學系: { groups: [
      { name: '智慧機械組', items: [CHARACTER, SCORE, OTHER(), ['work', '機械相關企業或機構服務 6 個月以上或特殊工作表現'], DIV()] },
      { name: '機器人系統組', items: [['course', '自學或參與機器人課程、科普活動'], CHARACTER, SCORE, ['contest', '國際奧林匹亞獲獎或選訓決賽結訓'], SCIENCE_CLASS, OTHER('（如數理能力或檢定）'), DIV()] },
    ] },
    材料科學與工程學系: [['experience', '曾參與科普活動'], CHARACTER, SCORE, SCIENCE_CLASS, OTHER('（如數理能力或檢定）'), DIV()],
    化學工程學系: [['experience', '曾參與科普活動'], CHARACTER, SCORE, SCIENCE_CLASS, OTHER('（如數理能力或檢定）'), DIV()],
    航太與系統工程學系: [SCORE, ['contest', '科展獲獎'], SCIENCE_CLASS, OTHER(), DIV()],
    環境工程與科學學系: [CHARACTER, SCORE, ['talent', '對環境領域有高度熱忱或學習潛力'], OTHER(), DIV()],
    會計學系: [['contest', '會計相關競賽獲獎或活動有特殊貢獻'], OTHER(), DIV()],
    財稅學系: [['contest', '商學相關競賽獲獎'], ['experience', '社會服務經驗或其他優良表現'], DIV()],
    合作經濟暨社會事業經營學系: [['experience', '國內外社會服務或志工具特殊貢獻'], ['contest', '社會企業創新或永續議題活動、競賽獲獎或貢獻'], ['work', '合作事業或社會企業工作 6 個月以上或特殊表現'], DIV()],
    統計學系: [['contest', '數據分析、程式、數理相關競賽得獎或社團參與'], ['work', '統計實習工作 6 個月以上或特殊工作表現'], DIV()],
    經濟學系: [['contest', '相關競賽獲獎或經濟活動特殊經歷'], ['work', '曾撰寫經濟議題論文或報告'], ['talent', '對財經數據有特殊掌握'], DIV()],
    企業管理學系: [['contest', '商業類競賽獲獎或商業相關證照'], ['work', '企管實習 1 個月以上或特殊工作表現'], DIV()],
    中國文學系: [['talent', '對文學或文化領域有高度熱忱與學習潛力'], ['work', '文藝創作、文化創意、設計行銷或媒體影音創作成果'], DIV()],
    外國語文學系: [['lang', '全民英檢中級初試或同等級英語測驗'], ['lang', '熟稔英文以外的第二外語'], DIV()],
    資訊工程學系: [['experience', '參與資訊科學或程式設計社團'], ['course', '參加教育部扎根高中職資訊科學教育計畫'], ['contest', '國際或全國資訊科學類競賽獲獎'], ['contest', '國際數理奧林匹亞獲獎或選訓決賽結訓'], SCIENCE_CLASS, ['contest', '高中數理或資訊學科能力競賽表現優良'], ['contest', '縣市數學或軟硬體競賽獲獎'], OTHER('（如數理能力或資訊檢定）'), DIV()],
    通訊工程學系: [['contest', '國內外數理或資訊學科能力競賽表現優良或得獎'], ['class', '曾就讀科學班或數理資優班'], ['course', '修習資訊科學或智慧創新課程表現優良'], ['experience', '數學、資訊、辯論、棋藝等社團表現優良'], ['cert', '電機、電子或資訊乙級或丙級技術士'], OTHER(), DIV()],
    土木工程學系: [SERVICE, ['work', '土木工程相關企業或機構服務 6 個月以上或特殊表現'], DIV()],
    水利工程與資源保育學系: [SERVICE, ['experience', '環境、水資源、水土或河川保育相關機構活動經驗'], NON_SCHOOL_DIV],
    運輸與物流學系: [SERVICE, ['work', '運輸物流相關企業或機構服務 6 個月以上或特殊表現'], NON_SCHOOL_DIV],
    土地管理學系: [SERVICE, ['work', '土地管理相關作品或活動經驗'], NON_SCHOOL_DIV],
    財務金融學系: [['lang', '高中期間取得數學、英文或其他語言檢定'], ['contest', '各類競賽表現殊為楷模'], OTHER(), DIV()],
    室內設計學士學位學程: FOUR,
    建築專業學院學士班: FOUR,
  },
};
