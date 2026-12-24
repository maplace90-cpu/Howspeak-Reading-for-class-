/**
 * Vercel Serverless Function — Gemini AI 보안 프록시 (/api/gemini)
 * - GitHub 저장소에 package.json이 없어도 바로 실행되는 CommonJS 형식입니다.
 * - Vercel 대시보드 Environment Variables에 `GEMINI_API_KEY`를 등록해 사용합니다.
 */

// 허용된 모델 목록 및 외부 API 키용 안정화 폴백 매핑
const MODEL_FALLBACKS = {
    'gemini-2.5-flash-preview-09-2025': ['gemini-2.5-flash', 'gemini-2.5-flash-preview-09-2025'],
    'gemini-2.5-flash': ['gemini-2.5-flash'],
    'gemini-2.5-flash-image-preview': ['gemini-2.5-flash-image-preview', 'gemini-2.5-flash-image'],
    'gemini-2.5-flash-image': ['gemini-2.5-flash-image', 'gemini-2.5-flash-image-preview'],
    'gemini-2.5-flash-preview-tts': ['gemini-2.5-flash-preview-tts']
};

module.exports = async function handler(req, res) {
    // CORS 및 메서드 검사
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') {
        return res.status(200).end();
    }

    if (req.method !== 'POST') {
        return res.status(405).json({ error: 'POST 요청만 허용됩니다.' });
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
        return res.status(500).json({
            error: 'Vercel 환경변수에 GEMINI_API_KEY가 설정되지 않았습니다.'
        });
    }

    try {
        const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
        const { model, payload } = body;

        if (!model || !payload) {
            return res.status(400).json({ error: 'model과 payload가 필요합니다.' });
        }

        const candidateModels = MODEL_FALLBACKS[model];
        if (!candidateModels) {
            return res.status(400).json({ error: `허용되지 않은 모델입니다: ${model}` });
        }

        let lastStatus = 500;
        let lastData = null;

        // 1순위 모델 시도 후 404(모델명 미지원) 시 자동으로 폴백 모델 재시도
        for (const targetModel of candidateModels) {
            const googleUrl = `https://generativelanguage.googleapis.com/v1beta/models/${targetModel}:generateContent?key=${apiKey}`;

            // TTS payload 내부의 model 필드도 실제 호출 모델명과 일치시킴
            const requestPayload = payload.model
                ? { ...payload, model: targetModel }
                : payload;

            const googleRes = await fetch(googleUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(requestPayload)
            });

            const data = await googleRes.json().catch(() => ({}));

            if (googleRes.ok) {
                return res.status(200).json(data);
            }

            lastStatus = googleRes.status;
            lastData = data;

            // 404가 아니면(예: 400, 403, 429) 재시도하지 않고 즉시 오류 반환
            if (googleRes.status !== 404) {
                break;
            }
        }

        return res.status(lastStatus).json(lastData || { error: 'Gemini API 호출 실패' });
    } catch (err) {
        return res.status(500).json({
            error: err?.message || '프록시 서버 내부 오류가 발생했습니다.'
        });
    }
};
