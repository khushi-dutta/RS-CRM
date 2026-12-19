import React, { useEffect, useState } from "react";
import { Modal, Form, Select, Input, DatePicker, message } from "antd";
import dayjs from "dayjs";
import { api } from "../lib/api";
import { errorText } from "../lib/documents";
import { Button } from "./ui/Button";

export type InteractionOutcome = "FOLLOW_UP" | "NEGOTIATION" | "LOST" | "NOTE";

interface LogInteractionModalProps {
  visible: boolean;
  lead: any;
  defaultOutcome?: InteractionOutcome;
  onClose: () => void;
  onSuccess?: () => void;
}

export const LogInteractionModal: React.FC<LogInteractionModalProps> = ({
  visible,
  lead,
  defaultOutcome,
  onClose,
  onSuccess,
}) => {
  const [form] = Form.useForm();
  const [loading, setLoading] = useState(false);
  const outcome: InteractionOutcome | undefined = Form.useWatch("outcome", form);

  useEffect(() => {
    if (visible) {
      form.resetFields();
      form.setFieldsValue({ outcome: defaultOutcome });
    }
  }, [visible, lead?.id, defaultOutcome, form]);

  const handleFinish = async (values: any) => {
    const payload: any = { notes: values.notes };
    if (values.outcome === "FOLLOW_UP") payload.followUpDate = values.followUpDate.format("YYYY-MM-DD");
    if (values.outcome === "NEGOTIATION") payload.status = "NEGOTIATION";
    if (values.outcome === "LOST") Object.assign(payload, { status: "LOST", lostReason: values.lostReason });
    try {
      setLoading(true);
      await api.patch(`/leads/${lead.id}`, payload);
      message.success(`Saved interaction for ${lead.name}`);
      onSuccess?.();
      onClose();
    } catch (err: any) {
      message.error(errorText(err, "Failed to save the interaction"));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal
      title={`Log Interaction — ${lead?.name || ""}`}
      open={visible}
      onCancel={onClose}
      footer={null}
      width={480}
      forceRender
    >
      <Form
        form={form}
        layout="vertical"
        onFinish={handleFinish}
        validateTrigger={["onBlur", "onSubmit"]}
        requiredMark={false}
      >
        <Form.Item name="outcome" label="Outcome" rules={[{ required: true, message: "Please choose an outcome" }]}>
          <Select
            placeholder="Select outcome"
            options={[
              { value: "FOLLOW_UP", label: "Follow up later" },
              // Negotiation starts once the customer has a proposal
              ...(lead?.status === "PROPOSAL_SENT" ? [{ value: "NEGOTIATION", label: "Move to negotiation" }] : []),
              { value: "LOST", label: "Not interested / Lost" },
              { value: "NOTE", label: "Save a note only" },
            ]}
          />
        </Form.Item>

        {outcome === "FOLLOW_UP" && (
          <Form.Item name="followUpDate" label="Follow-up Date" rules={[{ required: true, message: "Please select a date" }]}>
            <DatePicker className="w-full" disabledDate={(d) => d.isBefore(dayjs(), "day")} />
          </Form.Item>
        )}
        {outcome === "LOST" && (
          <Form.Item name="lostReason" label="Loss Reason" rules={[{ required: true, whitespace: true, message: "Please provide the reason" }]}>
            <Input placeholder="e.g. Chose a competitor, pricing mismatch" />
          </Form.Item>
        )}

        <Form.Item
          name="notes"
          label="Notes"
          rules={[{ required: outcome === "NOTE", whitespace: true, message: "Please write a note" }]}
        >
          <Input.TextArea rows={3} placeholder="Summarize the call or email exchange..." />
        </Form.Item>

        <div className="flex justify-end gap-2 mt-4 pt-4 border-t border-[rgba(0,0,0,0.07)] dark:border-white/10">
          <Button variant="secondary" onClick={onClose} disabled={loading}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" loading={loading}>
            Save Outcome
          </Button>
        </div>
      </Form>
    </Modal>
  );
};
