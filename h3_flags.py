"""Read the H3 pass-mode snapshot captured when the workflow is queued."""
import json
from comfy_api.latest import io


class H3PassFlags(io.ComfyNode):
    @classmethod
    def define_schema(cls):
        return io.Schema(node_id='MToolsH3PassFlags',display_name='H3 Studio Pass Flags',category='MTools',is_output_node=True,
            inputs=[io.AnyType.Input('trigger'),
                    io.Int.Input('studio_node_id',default=0,min=0,advanced=True,
                        tooltip='۰: انتخاب خودکار تنها نود H3 Studio؛ در صورت وجود چند استودیو، شناسهٔ نود را وارد کنید.'),
                    io.String.Input('h3_flags',default='',socketless=True)],
            outputs=[io.Int.Output('upscale_enabled'),io.Int.Output('derope_enabled')],
            description='پس از ورودی تریگر، حالت آپ‌اسکیل و دی‌روپ استودیو را به صورت صفر یا یک می‌دهد. وضعیت هنگام ارسال اجرا ثبت می‌شود.')

    @classmethod
    def fingerprint_inputs(cls,**kwargs):
        return float('nan')

    @classmethod
    def execute(cls,trigger,studio_node_id=0,h3_flags=''):
        try:value=json.loads(h3_flags)
        except (ValueError,TypeError):raise ValueError('وضعیت استودیو دریافت نشد؛ صفحه را تازه‌سازی کنید.') from None
        if not isinstance(value,dict) or any(type(value.get(k)) is not bool for k in ('upscale','derope')):
            raise ValueError('وضعیت استودیو معتبر نیست؛ صفحه را تازه‌سازی کنید.')
        if studio_node_id and str(value.get('node_id'))!=str(studio_node_id):
            raise ValueError('شناسهٔ استودیو با وضعیت ثبت‌شده مطابقت ندارد.')
        up=value['upscale']
        return io.NodeOutput(int(up),int(value['derope'] and not up))
