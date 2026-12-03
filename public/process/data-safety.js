window.confirmMasterDeletion=function(message,language){
  if(language==='vi'){
    if(!window.confirm('Xác nhận lần 1: Phạm vi ảnh hưởng khi xóa\n\n'+message+'\n\nSau khi duyệt, thay đổi sẽ ảnh hưởng đến tổng quan, BOM, trình sửa quy trình, trạng thái sản phẩm, điều phối và phát trên chuyền. Các phiên bản trước vẫn được giữ.'))return false;
    return window.confirm('Xác nhận lần 2: Bạn chắc chắn muốn xóa?\n\nVui lòng xác nhận đã đọc phạm vi ảnh hưởng ở bước trước. Chọn Hủy để giữ dữ liệu.');
  }
  if(!window.confirm('第一次確認：刪除影響範圍\n\n'+message+'\n\n核准後會影響總覽、BOM、製程編輯台、產品製程狀態、發送介面與產線播放。歷史版本仍保留。'))return false;
  return window.confirm('第二次確認：確定刪除？\n\n請確認已閱讀上一步的影響範圍。按取消可保留資料。');
};
