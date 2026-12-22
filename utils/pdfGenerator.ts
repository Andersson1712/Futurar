import { jsPDF } from 'jspdf';
import { getChapterImage, getRandomImage } from './images';
import { parseStoryPages } from './bookPages';
import type { StoryPage } from '../types';

interface Dedication {
    text: string;
    position: 'start' | 'end';
}

interface GeneratePDFOptions {
    title: string;
    content: string;
    protagonist: string;
    scenery: string;
    mission: string;
    style: string;
    pages?: StoryPage[];
    images?: Record<number, string>; // Legacy pre-loaded images
    dedication?: Dedication;
    onProgress?: (status: string) => void;
}

const CREAM: [number, number, number] = [253, 249, 240];
const INK: [number, number, number] = [45, 39, 32];
const GOLD: [number, number, number] = [176, 138, 74];
const SOFT_GOLD: [number, number, number] = [224, 207, 173];

const stripMarkdown = (text: string): string => {
    return text
        .replace(/\*\*(.*?)\*\*/g, '$1')
        .replace(/\*(.*?)\*/g, '$1')
        .replace(/#{1,6}\s?(.*?)\n/g, '$1\n')
        .replace(/\[(.*?)\]\(.*?\)/g, '$1')
        .replace(/`/g, '');
};

const loadImage = (url: string): Promise<string> => {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.src = url;
        img.onload = () => {
            const canvas = document.createElement('canvas');
            canvas.width = img.width;
            canvas.height = img.height;
            const ctx = canvas.getContext('2d');
            if (!ctx) return reject(new Error('No canvas context'));
            ctx.drawImage(img, 0, 0);
            resolve(canvas.toDataURL('image/jpeg', 0.85));
        };
        img.onerror = reject;
    });
};

function imageFormat(data: string): 'PNG' | 'JPEG' {
    return data.startsWith('data:image/png') ? 'PNG' : 'JPEG';
}

/** Draws the decorative page frame shared by story pages and dedication. */
function drawFrame(
    doc: jsPDF,
    pageWidth: number,
    pageHeight: number,
    margin: number,
    contentWidth: number,
) {
    doc.setFillColor(...CREAM);
    doc.rect(0, 0, pageWidth, pageHeight, 'F');

    doc.setDrawColor(...SOFT_GOLD);
    doc.setLineWidth(0.8);
    doc.rect(margin - 6, margin - 6, contentWidth + 12, pageHeight - margin * 2 + 12);

    doc.setDrawColor(...GOLD);
    doc.setLineWidth(0.3);
    doc.rect(margin - 3, margin - 3, contentWidth + 6, pageHeight - margin * 2 + 6);

    // Corner ornaments
    const corners = [
        [margin - 3, margin - 3],
        [pageWidth - margin + 3, margin - 3],
        [margin - 3, pageHeight - margin + 3],
        [pageWidth - margin + 3, pageHeight - margin + 3],
    ];
    doc.setFillColor(...GOLD);
    for (const [x, y] of corners) {
        doc.circle(x, y, 1.6, 'F');
    }
}

const FOOTER_OFFSET = 12;

function drawFooter(doc: jsPDF, pageWidth: number, pageHeight: number, text: string) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(140, 120, 90);
    doc.text(text, pageWidth / 2, pageHeight - FOOTER_OFFSET, {
        align: 'center',
    });
}

async function resolveImage(
    url: string | undefined,
): Promise<{ data: string; format: 'PNG' | 'JPEG' } | null> {
    if (!url) return null;

    try {
        const data = url.startsWith('http') || url.startsWith('blob:')
            ? await loadImage(url)
            : url;
        if (!data) return null;
        return { data, format: imageFormat(data) };
    } catch (error) {
        console.warn('Could not load image', error);
        return null;
    }
}

export const generateStoryPDF = async ({
    title,
    content,
    protagonist,
    scenery,
    mission,
    style,
    pages: inputPages,
    images = {},
    dedication,
    onProgress
}: GeneratePDFOptions): Promise<void> => {
    const doc = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: 'a4'
    });

    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const margin = 20;
    const contentWidth = pageWidth - (margin * 2);
    const storyPages = parseStoryPages(content, inputPages);

    const legacyImage = (pageNumber: number, index: number): string | undefined =>
        images[pageNumber] ?? images[index] ?? images[index + 1];

    // --- COVER ---
    onProgress?.('Preparando portada...');
    drawFrame(doc, pageWidth, pageHeight, margin, contentWidth);

    const coverUrl =
        storyPages[0]?.imageUrl ??
        images[0] ??
        legacyImage(1, 0) ??
        getRandomImage(scenery);
    const coverImage = await resolveImage(coverUrl);
    if (coverImage) {
        const imgWidth = 140;
        const imgHeight = 105;
        const imgY = 48;
        doc.setDrawColor(...GOLD);
        doc.setLineWidth(0.8);
        doc.roundedRect(
            (pageWidth - imgWidth) / 2 - 2,
            imgY - 2,
            imgWidth + 4,
            imgHeight + 4,
            2,
            2,
            'S',
        );
        doc.addImage(
            coverImage.data,
            coverImage.format,
            (pageWidth - imgWidth) / 2,
            imgY,
            imgWidth,
            imgHeight,
        );
    }

    doc.setFont('times', 'bold');
    doc.setFontSize(28);
    doc.setTextColor(...INK);
    const coverTitle = doc.splitTextToSize(title, contentWidth - 10);
    doc.text(coverTitle, pageWidth / 2, 180, { align: 'center' });

    doc.setFont('times', 'italic');
    doc.setFontSize(14);
    doc.setTextColor(90, 74, 52);
    doc.text(`${protagonist} en ${scenery}`, pageWidth / 2, 210, {
        align: 'center',
        maxWidth: contentWidth - 10,
    });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(11);
    doc.setTextColor(110, 96, 78);
    const metaY = 226;
    doc.text(`Misión: ${mission}`, pageWidth / 2, metaY, {
        align: 'center',
        maxWidth: contentWidth,
    });
    doc.text(`Estilo: ${style}`, pageWidth / 2, metaY + 7, { align: 'center' });

    drawFooter(doc, pageWidth, pageHeight, 'Generado con Futurar');

    // --- DEDICATION (START) ---
    if (dedication && dedication.position === 'start') {
        onProgress?.('Añadiendo dedicatoria...');
        doc.addPage();
        drawFrame(doc, pageWidth, pageHeight, margin, contentWidth);
        doc.setFont('times', 'italic');
        doc.setFontSize(18);
        doc.setTextColor(...INK);
        const splitDedication = doc.splitTextToSize(
            dedication.text,
            contentWidth - 40,
        );
        const textHeight = splitDedication.length * 9;
        doc.text(
            splitDedication,
            pageWidth / 2,
            pageHeight / 2 - textHeight / 2,
            { align: 'center' },
        );
        drawFooter(doc, pageWidth, pageHeight, 'Dedicatoria');
    }

    // --- STORY PAGES ---
    for (let idx = 0; idx < storyPages.length; idx++) {
        const page = storyPages[idx];
        const pageNumber = idx + 1;
        onProgress?.(`Preparando página ${pageNumber} de ${storyPages.length}...`);
        doc.addPage();
        drawFrame(doc, pageWidth, pageHeight, margin, contentWidth);

        let currentY = margin + 6;

        // Page illustration (4:3)
        const pageUrl =
            page.imageUrl ??
            legacyImage(page.pageNumber, idx) ??
            getChapterImage(scenery, pageNumber);
        const pageImage = await resolveImage(pageUrl);
        const imgWidth = contentWidth;
        const imgHeight = (imgWidth * 3) / 4;

        if (pageImage) {
            doc.addImage(
                pageImage.data,
                pageImage.format,
                margin,
                currentY,
                imgWidth,
                imgHeight,
            );
            doc.setDrawColor(...GOLD);
            doc.setLineWidth(0.6);
            doc.rect(margin, currentY, imgWidth, imgHeight);
        } else {
            doc.setFillColor(...SOFT_GOLD);
            doc.roundedRect(margin, currentY, imgWidth, imgHeight, 3, 3, 'F');
            doc.setFont('times', 'italic');
            doc.setFontSize(16);
            doc.setTextColor(120, 98, 66);
            doc.text(
                `Página ${pageNumber}`,
                pageWidth / 2,
                currentY + imgHeight / 2,
                { align: 'center' },
            );
        }
        currentY += imgHeight + 8;

        // Running title
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8);
        doc.setTextColor(150, 125, 88);
        doc.text(title.toUpperCase(), pageWidth / 2, 15, {
            align: 'center',
            maxWidth: contentWidth,
        });

        // Body text
        doc.setFont('times', 'normal');
        doc.setFontSize(12);
        doc.setTextColor(...INK);
        const bodyLines = doc.splitTextToSize(
            stripMarkdown(page.content).trim(),
            contentWidth,
        );
        const lineHeight = 6.2;
        const bottomLimit = pageHeight - margin - 6;

        for (const line of bodyLines) {
            if (currentY > bottomLimit) {
                doc.addPage();
                drawFrame(doc, pageWidth, pageHeight, margin, contentWidth);
                doc.setFont('helvetica', 'bold');
                doc.setFontSize(8);
                doc.setTextColor(150, 125, 88);
                doc.text(title.toUpperCase(), pageWidth / 2, 15, {
                    align: 'center',
                    maxWidth: contentWidth,
                });
                currentY = margin + 4;
                doc.setFont('times', 'normal');
                doc.setFontSize(12);
                doc.setTextColor(...INK);
            }
            doc.text(line, margin, currentY);
            currentY += lineHeight;
        }

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9);
        doc.setTextColor(140, 120, 90);
        doc.text(
            `Página ${pageNumber} de ${storyPages.length}`,
            pageWidth / 2,
            pageHeight - FOOTER_OFFSET,
            { align: 'center' },
        );
    }

    // --- DEDICATION (END) ---
    if (dedication && dedication.position === 'end') {
        doc.addPage();
        drawFrame(doc, pageWidth, pageHeight, margin, contentWidth);
        doc.setFont('times', 'italic');
        doc.setFontSize(18);
        doc.setTextColor(...INK);
        const splitDedication = doc.splitTextToSize(
            dedication.text,
            contentWidth - 40,
        );
        const textHeight = splitDedication.length * 9;
        doc.text(
            splitDedication,
            pageWidth / 2,
            pageHeight / 2 - textHeight / 2,
            { align: 'center' },
        );
        drawFooter(doc, pageWidth, pageHeight, 'Dedicatoria');
    }

    const safeFileName = `${protagonist}_en_${scenery}`
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-zA-Z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '');
    doc.save(`${safeFileName || 'cuento'}.pdf`);
};
