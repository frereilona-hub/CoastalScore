/* CoastalScore V2 — financial domain engine. Pure calculations; no external data. */
(function(root){
 'use strict';
 function calculateFinancials(input){
  const required=['purchasePrice','monthlyRent','annualInsurance','annualTax','annualUpkeep','vacancyRate','managementRate','annualHoa','annualCapex'];
  const v={},errors=[];
  required.forEach(k=>{const n=Number(input[k]);if(input[k]===''||input[k]==null||!Number.isFinite(n))errors.push(k+':missing_or_invalid');else v[k]=n;});
  if(errors.length)return{ok:false,errors};
  if(v.purchasePrice<=0)errors.push('purchasePrice:must_be_positive');
  ['monthlyRent','annualInsurance','annualTax','annualUpkeep','annualHoa','annualCapex'].forEach(k=>{if(v[k]<0)errors.push(k+':must_be_non_negative');});
  ['vacancyRate','managementRate'].forEach(k=>{if(v[k]<0||v[k]>100)errors.push(k+':out_of_range');});
  if(errors.length)return{ok:false,errors};
  const gross=v.monthlyRent*12,effective=gross*(1-v.vacancyRate/100),management=effective*v.managementRate/100;
  const noi=effective-v.annualInsurance-v.annualTax-v.annualUpkeep-management-v.annualHoa,cash=noi-v.annualCapex;
  const stressEffective=gross*.9*(1-Math.min(100,v.vacancyRate+5)/100);
  const stressNoi=stressEffective-v.annualInsurance*1.25-v.annualTax*1.15-v.annualUpkeep*1.15-stressEffective*v.managementRate/100-v.annualHoa;
  const stressCash=stressNoi-v.annualCapex;
  const out={ok:true,currency:'USD',annualGrossRent:gross,annualEffectiveRent:effective,managementCost:management,noi,cashFlow:cash,grossYield:gross/v.purchasePrice*100,netOperatingYield:noi/v.purchasePrice*100,insuranceToGrossRent:gross>0?v.annualInsurance/gross*100:null,stressNoi,stressCashFlow:stressCash,stressNetOperatingYield:stressNoi/v.purchasePrice*100,resilience:cash>=0&&stressCash>=0?'resilient':cash>=0?'sensitive':'negative'};
  const keys=['downPaymentPercent','annualInterestRate','loanTermYears'],provided=keys.every(k=>input[k]!==''&&input[k]!=null);
  if(provided){
   const down=Number(input.downPaymentPercent),rate=Number(input.annualInterestRate),years=Number(input.loanTermYears);
   if(!Number.isFinite(down)||down<0||down>=100||!Number.isFinite(rate)||rate<0||rate>30||!Number.isFinite(years)||years<1||years>50)out.debtError='loan_parameters_out_of_range';
   else{const equity=v.purchasePrice*down/100,principal=v.purchasePrice-equity,mr=rate/1200,months=years*12,payment=mr===0?principal/months:principal*mr/(1-Math.pow(1+mr,-months)),debt=payment*12;out.equity=equity;out.annualDebtService=debt;out.leveragedCashFlow=cash-debt;out.stressLeveragedCashFlow=stressCash-debt;out.cashOnCash=equity>0?out.leveragedCashFlow/equity*100:null;out.dscr=debt>0?noi/debt:null;}
  }else if(keys.some(k=>input[k]!==''&&input[k]!=null))out.debtError='incomplete_loan_parameters';
  return out;
 }
 root.CoastalScoreCore=Object.freeze({version:'2.0.0',calculateFinancials});
})(window);
