const {parentPort,workerData}=require('node:worker_threads');
(async()=>{
  try{
    const data=Buffer.from(workerData.data,'base64'),ext=workerData.ext;
    let value='';
    if(ext==='pdf'){const{PDFParse}=require('pdf-parse');const parser=new PDFParse({data});try{value=(await parser.getText()).text;}finally{await parser.destroy();}}
    else if(ext==='docx'){value=(await require('mammoth').extractRawText({buffer:data})).value;}
    else if(ext==='xlsx'){const ExcelJS=require('exceljs');const book=new ExcelJS.Workbook();await book.xlsx.load(data);for(const sheet of book.worksheets.slice(0,10)){value+='\n# '+sheet.name+'\n';sheet.eachRow((row,index)=>{if(index<=200)value+=row.values.slice(1,21).map(cell=>typeof cell==='object'?JSON.stringify(cell):String(cell??'')).join('\t')+'\n';});}}
    else value=data.toString('utf8');
    parentPort.postMessage({text:String(value).slice(0,60000),truncated:String(value).length>60000});
  }catch(error){parentPort.postMessage({error:String(error.message).slice(0,500)});}
})();
