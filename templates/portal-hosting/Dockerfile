# The portal image: nginx serving a site `design portal` already assembled,
# with any Storybook and Widgetbook builds in its subdirectories. Copy this
# directory into your repository (say deploy/portal), then:
#
#   design portal --out deploy/portal/dist
#   docker build -t design-portal deploy/portal
FROM nginx:1.29-alpine

RUN rm /etc/nginx/conf.d/default.conf
COPY nginx/ /etc/nginx/conf.d/
COPY dist/ /usr/share/nginx/html/

EXPOSE 8080
USER nginx
