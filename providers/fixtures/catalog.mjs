export const voiceSample = 'I paid ₹800 for lunch. Split equally with everyone.';

export const receipts = {
  simple: {merchant_name:'Goa Airport Taxi',category:'Transport',total_paise:'84000',subtotal_paise:'84000',
    occurred_at:null,payment_ref_id:null,line_items:[],adjustments:[]},
  itemized: {merchant_name:'Goa Beach Shack',category:'Food',total_paise:'99750',subtotal_paise:'95000',
    occurred_at:null,payment_ref_id:null,line_items:[{name:'Paneer tikka',quantity:1,unit_price_paise:'45000'},
      {name:'Lime soda',quantity:2,unit_price_paise:'10000'},{name:'Fish curry',quantity:1,unit_price_paise:'30000'}],
    adjustments:[{label:'GST',amount_paise:'4750'}]},
  soft: {merchant_name:'Baga Bay Foods Pvt Ltd',category:'Food',total_paise:'99750',subtotal_paise:'99750',
    occurred_at:null,payment_ref_id:null,line_items:[],adjustments:[]},
  hard: {merchant_name:'Sunset Kitchen',category:'Food',total_paise:'150000',subtotal_paise:'150000',
    occurred_at:null,payment_ref_id:'UPI-GOA-0001',line_items:[],adjustments:[]}
};
