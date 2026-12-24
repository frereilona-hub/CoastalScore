/* CoastalScore V2.1 — financial domain engine. Pure calculations; no external data. */
(function(root){
 'use strict';
 const DEFAULT_STRESS=Object.freeze({
  rentDeclinePercent:10,
  vacancyIncreasePoints:5,
  insuranceIncreasePercent:25,
  taxIncreasePercent:15,
  upkeepIncreasePercent:15
 });
 function calculateFinancials(input){
  input=input||{};
  const required=['purchasePrice','monthlyRent','annualInsurance','annualTax','annualUpkeep','vacancyRate','managementRate','annualHoa','annualCapex'];
  const optionalCosts=['acquisitionCosts','initialRenovation'];
  const stressKeys=Object.keys(DEFAULT_STRESS);
  const v={},errors=[];
  required.forEach(k=>{const n=Number(input[k]);if(input[k]===''||input[k]==null||!Number.isFinite(n))errors.push(k+':missing_or_invalid');else v[k]=n;});
  optionalCosts.forEach(k=>{const raw=input[k];const n=raw==null||raw===''?0:Number(raw);if(!Number.isFinite(n)||n<0)errors.push(k+':must_be_non_negative');else v[k]=n;});
  const stress={};
  stressKeys.forEach(k=>{const raw=input[k];const n=raw==null||raw===''?DEFAULT_STRESS[k]:Number(raw);const max=(k==='rentDeclinePercent'||k==='vacancyIncreasePoints')?100:500;if(!Number.isFinite(n)||n<0||n>max)errors.push(k+':out_of_range');else stress[k]=n;});
  if(errors.length)return{ok:false,errors};
  if(v.purchasePrice<=0)errors.push('purchasePrice:must_be_positive');
  ['monthlyRent','annualInsurance','annualTax','annualUpkeep','annualHoa','annualCapex'].forEach(k=>{if(v[k]<0)errors.push(k+':must_be_non_negative');});
  ['vacancyRate','managementRate'].forEach(k=>{if(v[k]<0||v[k]>100)errors.push(k+':out_of_range');});
  if(errors.length)return{ok:false,errors};
  const gross=v.monthlyRent*12,effective=gross*(1-v.vacancyRate/100),management=effective*v.managementRate/100;
  const noi=effective-v.annualInsurance-v.annualTax-v.annualUpkeep-management-v.annualHoa,cash=noi-v.annualCapex;
  const allInInvestment=v.purchasePrice+v.acquisitionCosts+v.initialRenovation;
  const stressedGross=gross*(1-stress.rentDeclinePercent/100);
  const stressedVacancy=Math.min(100,v.vacancyRate+stress.vacancyIncreasePoints);
  const stressEffective=stressedGross*(1-stressedVacancy/100);
  const stressNoi=stressEffective-v.annualInsurance*(1+stress.insuranceIncreasePercent/100)-v.annualTax*(1+stress.taxIncreasePercent/100)-v.annualUpkeep*(1+stress.upkeepIncreasePercent/100)-stressEffective*v.managementRate/100-v.annualHoa;
  const stressCash=stressNoi-v.annualCapex;
  const out={
   ok:true,version:'2.1.0',currency:'USD',
   annualGrossRent:gross,annualEffectiveRent:effective,managementCost:management,
   noi,cashFlow:cash,grossYield:gross/v.purchasePrice*100,
   netOperatingYield:noi/v.purchasePrice*100,
   allInInvestment,acquisitionCosts:v.acquisitionCosts,initialRenovation:v.initialRenovation,
   grossYieldOnAllInCost:gross/allInInvestment*100,
   netOperatingYieldOnAllInCost:noi/allInInvestment*100,
   insuranceToGrossRent:gross>0?v.annualInsurance/gross*100:null,
   stressNoi,stressCashFlow:stressCash,stressNetOperatingYield:stressNoi/v.purchasePrice*100,
   stressNetOperatingYieldOnAllInCost:stressNoi/allInInvestment*100,
   stressAssumptions:{...stress},resilience:cash>=0&&stressCash>=0?'resilient':cash>=0?'sensitive':'negative'
  };
  const keys=['downPaymentPercent','annualInterestRate','loanTermYears'],provided=keys.every(k=>input[k]!==''&&input[k]!=null);
  if(provided){
   const down=Number(input.downPaymentPercent),rate=Number(input.annualInterestRate),years=Number(input.loanTermYears);
   if(!Number.isFinite(down)||down<0||down>=100||!Number.isFinite(rate)||rate<0||rate>30||!Number.isFinite(years)||years<1||years>50)out.debtError='loan_parameters_out_of_range';
   else{const equity=v.purchasePrice*down/100,principal=v.purchasePrice-equity,mr=rate/1200,months=years*12,payment=mr===0?principal/months:principal*mr/(1-Math.pow(1+mr,-months)),debt=payment*12;out.equity=equity;out.annualDebtService=debt;out.leveragedCashFlow=cash-debt;out.stressLeveragedCashFlow=stressCash-debt;out.cashOnCash=equity>0?out.leveragedCashFlow/equity*100:null;out.dscr=debt>0?noi/debt:null;}
  }else if(keys.some(k=>input[k]!==''&&input[k]!=null))out.debtError='incomplete_loan_parameters';
  return out;
 }
 root.CoastalScoreCore=Object.freeze({version:'2.1.0',calculateFinancials,DEFAULT_STRESS});
})(window);
