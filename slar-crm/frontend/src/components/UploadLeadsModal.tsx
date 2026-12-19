import React, { useState } from "react";
import { Modal, Upload, message } from "antd";
import { Download, FileSpreadsheet } from "lucide-react";
import { api as backendApi } from "../lib/api";
import { Button } from "./ui/Button";
import { errorText, saveCsv } from '../lib/documents';

interface UploadLeadsModalProps {
  visible: boolean;
  onClose: () => void;
  onSuccess?: () => void;
}

export const UploadLeadsModal: React.FC<UploadLeadsModalProps> = ({ visible, onClose, onSuccess }) => {
  const [file, setFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);

  const handleUpload = async () => {
    if (!file) {
      message.error('Please select a file to upload');
      return;
    }
    try {
      setLoading(true);
      const formData = new FormData();
      formData.append('file', file);
      const res = await backendApi.post('/leads/bulk-upload', formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      const { inserted, errors } = res.data.data;
      if (inserted) message.success(`Uploaded ${inserted} leads successfully`);
      if (errors.length) {
        Modal.warning({
          title: errors.length === 1 ? '1 row was not uploaded' : `${errors.length} rows were not uploaded`,
          content: (
            <div className="mt-2 space-y-3">
              <div className="max-h-[300px] overflow-y-auto space-y-1 text-[13px] text-[#6E6E73]">
                {errors.map((e: any, i: number) => (
                  <div key={i} className="tabular-nums">Row {e.row}: {e.reason}</div>
                ))}
              </div>
              <Button
                size="compact"
                icon={<Download size={13} />}
                onClick={() => saveCsv('rows-not-uploaded.csv', ['Row', 'Reason'], errors.map((e: any) => [e.row, e.reason]))}
              >
                Download this list
              </Button>
            </div>
          ),
        });
      }
      if (onSuccess) onSuccess();
      setFile(null);
      onClose();
    } catch (err: any) {
      message.error(errorText(err, "Failed to upload leads"));
    } finally {
      setLoading(false);
    }
  };

  const beforeUpload = (newFile: File) => {
    setFile(newFile);
    return false;
  };

  return (
    <Modal
      title="Import Leads from Spreadsheet"
      open={visible}
      onCancel={onClose}
      footer={null}
      width={460}
      destroyOnHidden
    >
      <Upload.Dragger
        maxCount={1}
        beforeUpload={beforeUpload}
        accept=".xlsx,.xls,.csv"
        onRemove={() => setFile(null)}
        className="!rounded-[12px] !border-[rgba(0,0,0,0.12)] dark:!border-white/15 !bg-[#F9FAFB] dark:!bg-white/5"
      >
        <div className="py-4 flex flex-col items-center">
          <div className="w-10 h-10 rounded-full bg-[#EAF3FF] text-[#0071E3] flex items-center justify-center mb-3">
            <FileSpreadsheet size={18} strokeWidth={1.5} />
          </div>
          <p className="text-[13.5px] font-medium text-[#1D1D1F] m-0">
            Click or drag an Excel / CSV file here
          </p>
          <p className="text-[12px] text-[#86868B] mt-1 mb-0">
            Supports .xlsx, .xls, and .csv formats
          </p>
        </div>
      </Upload.Dragger>

      <div className="flex justify-end gap-2 mt-5 pt-4 border-t border-[rgba(0,0,0,0.07)] dark:border-white/10">
        <Button variant="secondary" onClick={onClose} disabled={loading}>
          Cancel
        </Button>
        <Button variant="primary" loading={loading} disabled={!file} onClick={handleUpload}>
          Import Leads
        </Button>
      </div>
    </Modal>
  );
};
